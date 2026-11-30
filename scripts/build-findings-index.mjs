#!/usr/bin/env node
// Builds app/data/findings-index.json from the Web3 Audit Corpus
// (Dickson Wu, https://github.com/DicksonWu654/web3-audit-corpus).
//
// Derived metadata/annotations: CC BY 4.0. Finding titles and body text remain the
// copyright of the publishing audit firms, so the generated index is NOT committed
// (see .gitignore) — it is rebuilt from the pinned release at build time.
//
// Plain-text mirror of the same release: https://github.com/DicksonWu654/web3-audit-findings
//
// Changes made when adapting the data: filtered to Critical/High/Medium findings with released
// body text, excluding gas/quality/unclassified/consensus-node classes and findings whose
// only known languages are non-EVM; de-duplicated by (project, title); body text whitespace-
// collapsed and cut to an excerpt. Every entry keeps its link to the original report.
//
// Usage:
//   node scripts/build-findings-index.mjs              # download pinned release (cached)
//   node scripts/build-findings-index.mjs --input f.jsonl.gz
//   FINDINGS_INDEX_SKIP=1 node scripts/...             # write an empty index
//
// Never fails the build: on any error it writes an empty index and warns.

import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import { createGunzip } from 'node:zlib'

const VERSION = '1.3.0'
const URL_ = `https://github.com/DicksonWu654/web3-audit-corpus/releases/download/v${VERSION}/findings.jsonl.gz`
const SHA256 = 'a7bff437b3ec3ed832b98cc5a24f51e9de01c6ebb9764b68c5795c2a1157d0ff'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(ROOT, 'app/data/findings-index.json')
const CACHE_DIR = process.env.FINDINGS_CACHE_DIR || join(ROOT, 'node_modules/.cache/web3-audit-corpus')
const CACHE_FILE = join(CACHE_DIR, `findings-${VERSION}.jsonl.gz`)

// Medium findings get a shorter excerpt: they widen attack-vector coverage and lead discovery
// without doubling the index size.
const EXCERPT_CHARS = { critical: 700, high: 700, medium: 420 }
const KEEP_SEVERITIES = new Set(Object.keys(EXCERPT_CHARS))
const DROP_GROUPS = new Set(['gas', 'quality', 'unclassified', 'consensus_node'])
const EVM_LANGS = new Set(['solidity', 'vyper', 'yul'])

function writeIndex(docs, note) {
  mkdirSync(dirname(OUT), { recursive: true })
  const payload = {
    source: 'Web3 Audit Corpus, Dickson Wu, https://github.com/DicksonWu654/web3-audit-corpus',
    version: VERSION,
    license: 'Metadata CC BY 4.0; finding text (c) the publishing audit firm — see original_url',
    note,
    // Columns: title, severity, firm, project, year, vulnLeaf, url, excerpt, attribution
    docs,
  }
  writeFileSync(OUT, JSON.stringify(payload))
}

async function sha256(file) {
  const h = createHash('sha256')
  await pipeline(createReadStream(file), h)
  return h.digest('hex')
}

async function download() {
  if (existsSync(CACHE_FILE) && (await sha256(CACHE_FILE)) === SHA256) return CACHE_FILE
  mkdirSync(CACHE_DIR, { recursive: true })
  console.log(`[findings-index] downloading ${URL_}`)
  const res = await fetch(URL_, { redirect: 'follow' })
  if (!res.ok || !res.body) throw new Error(`download failed: HTTP ${res.status}`)
  const tmp = join(tmpdir(), `findings-${process.pid}.jsonl.gz`)
  await pipeline(Readable.fromWeb(res.body), createWriteStream(tmp))
  const got = await sha256(tmp)
  if (got !== SHA256) throw new Error(`checksum mismatch: expected ${SHA256}, got ${got}`)
  renameSync(tmp, CACHE_FILE)
  return CACHE_FILE
}

function isEvmCandidate(langs) {
  const known = (langs || []).map((l) => String(l).toLowerCase()).filter((l) => l && l !== 'unknown')
  return known.length === 0 || known.some((l) => EVM_LANGS.has(l))
}

// Split on '\n' only — node:readline also splits on U+2028/U+2029, which occur raw inside
// some finding bodies and would cut a JSON object in half.
async function* jsonLines(input) {
  let buf = ''
  for await (const chunk of createReadStream(input).pipe(createGunzip()).setEncoding('utf8')) {
    buf += chunk
    let nl
    while ((nl = buf.indexOf('\n')) !== -1) {
      yield buf.slice(0, nl)
      buf = buf.slice(nl + 1)
    }
  }
  if (buf) yield buf
}

async function build(input) {
  const seen = new Set()
  const docs = []
  let rows = 0
  for await (const line of jsonLines(input)) {
    if (!line) continue
    rows++
    const r = JSON.parse(line)
    if (!KEEP_SEVERITIES.has(r.severity)) continue
    if (r.body_text_status !== 'present' || r.text_withheld || !r.body_text) continue
    if (DROP_GROUPS.has(r.vuln_group) || !r.vuln_group) continue
    if (!isEvmCandidate(r.languages)) continue
    const title = String(r.title || '').replace(/\s+/g, ' ').trim()
    if (title.length < 8) continue
    const key = `${String(r.project).toLowerCase()}|${title.toLowerCase()}`
    if (seen.has(key)) continue
    seen.add(key)
    const body = r.body_text.replace(/\s+/g, ' ').trim()
    const max = EXCERPT_CHARS[r.severity]
    const excerpt = body.length > max ? body.slice(0, max).replace(/\s\S*$/, '') + ' …' : body
    docs.push([
      title.slice(0, 200),
      r.severity,
      r.firm || r.firm_id || '',
      r.project || '',
      r.audit_year ?? null,
      r.vuln_leaf || r.vuln_group,
      r.original_url || r.text_source_url || '',
      excerpt,
      r.text_attribution || null,
    ])
  }
  return { rows, docs }
}

try {
  if (process.env.FINDINGS_INDEX_SKIP) {
    writeIndex([], 'skipped via FINDINGS_INDEX_SKIP')
    console.log('[findings-index] skipped (empty index written)')
  } else {
    const argIdx = process.argv.indexOf('--input')
    const input = argIdx > -1 ? resolve(process.argv[argIdx + 1]) : await download()
    const t0 = Date.now()
    const { rows, docs } = await build(input)
    writeIndex(docs, `built from ${rows} rows`)
    const mb = (readFileSync(OUT).length / 1048576).toFixed(1)
    console.log(`[findings-index] ${docs.length} findings indexed from ${rows} rows (${mb} MB, ${Date.now() - t0} ms)`)
  }
} catch (err) {
  console.warn(`[findings-index] WARNING: ${err?.message || err} — writing empty index; audits will run without corpus precedent`)
  writeIndex([], `build failed: ${err?.message || err}`)
}
