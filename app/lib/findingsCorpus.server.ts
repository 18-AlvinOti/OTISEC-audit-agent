// Retrieval over the Web3 Audit Corpus (Dickson Wu, https://github.com/DicksonWu654/web3-audit-corpus).
// The index (app/data/findings-index.json) is generated at build time by
// scripts/build-findings-index.mjs and is not committed — finding text stays the copyright
// of the publishing audit firms; metadata/annotations are CC BY 4.0.
//
// Plain-text mirror of the same release: https://github.com/DicksonWu654/web3-audit-findings
//
// Ranking: BM25 over each finding's title (weighted x3), vulnerability class and body
// excerpt, queried with the distinctive identifiers in the uploaded code (camelCase split).
// Multi-file uploads are queried per file so every contract gets its own precedent.
//
// Three uses per audit:
//   matchCorpusFindings  — the most similar past findings, quoted into the prompt
//   attackVectorProfile  — which vulnerability classes dominate findings in similar code;
//                          the model must hunt each one and report it as a finding or lead
//   precedentsFor        — after the model answers, links each finding/lead to past findings
//                          with the same root cause

import type { CorpusRef, CorpusVector } from './data'

export interface CorpusFinding {
  title: string
  severity: string
  firm: string
  project: string
  year: number | null
  vulnClass: string
  url: string
  excerpt: string
  attribution: string | null
  score: number
}

type Row = [string, string, string, string, number | null, string, string, string, string | null]

interface Index {
  docs: Row[]
  postings: Map<string, { doc: Int32Array; tf: Float32Array }>
  docLen: Float32Array
  avgLen: number
}

const STOP = new Set(`
the and for are but not you all any can had her was one our out get has him his how its may new now old see two way who did
let put say she too use this that with from have will your what when where which while been were they them then than there
these those into only also some such each other more most must should would could does done being because about after before
over under between through during without within upon same very just like make made many much here once both either neither
function returns return uint256 uint128 uint64 uint32 uint16 uint8 uint int256 int address bool bytes bytes32 string memory
storage calldata public private internal external view pure payable virtual override contract interface library import pragma
solidity require revert emit event modifier mapping struct enum constructor true false msg sender value data length push
assert error unchecked assembly abstract immutable constant using type new delete else this super block number timestamp
code line lines file files issue issues finding findings recommendation recommend recommended description impact severity
high critical medium low risk status fixed resolved acknowledged team audit auditor protocol user users contracts functions
call calls called value values amount amounts token tokens set sets check checks case cases result results allow allows
example following note able possible lead leads instead however therefore since even still well need needs given time
`.split(/\s+/).filter(Boolean))

function tokenize(text: string): string[] {
  const out: string[] = []
  const words = text
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
  for (let w of words) {
    if (w.length < 3 || w.length > 30 || /^\d+$/.test(w)) continue
    if (w.length > 4 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1)
    if (!STOP.has(w)) out.push(w)
  }
  return out
}

let indexPromise: Promise<Index | null> | null = null

async function loadIndex(): Promise<Index | null> {
  try {
    const mod = await import('../data/findings-index.json', { with: { type: 'json' } })
    const docs = ((mod.default ?? mod) as unknown as { docs: Row[] }).docs || []
    if (!docs.length) return null

    const tmp = new Map<string, { doc: number[]; tf: number[] }>()
    const docLen = new Float32Array(docs.length)
    let total = 0
    docs.forEach((d, i) => {
      const counts = new Map<string, number>()
      const add = (toks: string[], w: number) => toks.forEach((t) => counts.set(t, (counts.get(t) || 0) + w))
      add(tokenize(d[0]), 3)
      add(tokenize(d[5].replace(/[._]/g, ' ')), 1)
      add(tokenize(d[7]), 1)
      let len = 0
      for (const [t, c] of counts) {
        len += c
        let p = tmp.get(t)
        if (!p) tmp.set(t, (p = { doc: [], tf: [] }))
        p.doc.push(i)
        p.tf.push(c)
      }
      docLen[i] = len
      total += len
    })
    const postings = new Map<string, { doc: Int32Array; tf: Float32Array }>()
    for (const [t, p] of tmp) postings.set(t, { doc: Int32Array.from(p.doc), tf: Float32Array.from(p.tf) })
    return { docs, postings, docLen, avgLen: total / docs.length }
  } catch (err) {
    console.warn('[findingsCorpus] index unavailable:', err instanceof Error ? err.message : err)
    return null
  }
}

export async function corpusSize(): Promise<number> {
  return (await getIndex())?.docs.length ?? 0
}

function getIndex() {
  indexPromise ??= loadIndex()
  return indexPromise
}

// Critical/High precedent outranks Medium at equal textual similarity.
const SEV_WEIGHT: Record<string, number> = { critical: 1.15, high: 1, medium: 0.8 }

/** BM25 over the index. Returns doc indices with score > 0, best first (capped). */
function rank(idx: Index, text: string, maxTerms = 60, cap = 600): { ranked: number[]; scores: Float32Array } {
  const N = idx.docs.length
  const scores = new Float32Array(N)

  // Query terms: distinctive tokens, weighted by IDF × log(1 + frequency in the query text).
  const qTf = new Map<string, number>()
  for (const t of tokenize(text)) qTf.set(t, (qTf.get(t) || 0) + 1)
  const terms: { t: string; w: number; idf: number }[] = []
  for (const [t, c] of qTf) {
    const p = idx.postings.get(t)
    if (!p || p.doc.length > N * 0.15 || p.doc.length < 2) continue
    const idf = Math.log(1 + (N - p.doc.length + 0.5) / (p.doc.length + 0.5))
    terms.push({ t, idf, w: idf * Math.log(1 + c) })
  }
  terms.sort((a, b) => b.w - a.w)
  const query = terms.slice(0, maxTerms)
  if (!query.length) return { ranked: [], scores }

  const k1 = 1.2
  const b = 0.75
  for (const { t, idf } of query) {
    const qw = Math.log(1 + (qTf.get(t) || 1))
    const p = idx.postings.get(t)!
    for (let j = 0; j < p.doc.length; j++) {
      const d = p.doc[j]
      const tf = p.tf[j]
      scores[d] += qw * idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * idx.docLen[d]) / idx.avgLen)))
    }
  }
  const ranked: number[] = []
  for (let i = 0; i < N; i++) {
    if (scores[i] > 0) {
      scores[i] *= SEV_WEIGHT[idx.docs[i][1]] ?? 0.8
      ranked.push(i)
    }
  }
  ranked.sort((a, c) => scores[c] - scores[a])
  return { ranked: ranked.slice(0, cap), scores }
}

/** Split a concatenated upload (`// ===== FILE: x =====` headers from the client) into files. */
function splitFiles(code: string): string[] {
  const parts = code.split(/^\/\/ ===== FILE: .+ =====$/m).map((p) => p.trim()).filter((p) => p.length > 200)
  if (parts.length <= 1) return [code]
  // Largest files first — they carry most of the logic — capped to bound CPU time.
  return parts.sort((a, b) => b.length - a.length).slice(0, 10)
}

/** Per-file rankings merged round-robin, so one large file can't monopolise the results. */
function rankCode(idx: Index, code: string, perFileCap = 400): { order: number[]; score: Map<number, number> } {
  const files = splitFiles(code)
  const lists = files.map((f) => rank(idx, f, 60, perFileCap))
  const score = new Map<number, number>()
  const order: number[] = []
  const longest = Math.max(0, ...lists.map((l) => l.ranked.length))
  for (let r = 0; r < longest; r++) {
    for (const l of lists) {
      const d = l.ranked[r]
      if (d === undefined) continue
      const s = l.scores[d]
      if (!score.has(d)) order.push(d)
      score.set(d, Math.max(score.get(d) || 0, s))
    }
  }
  return { order, score }
}

function toFinding(idx: Index, i: number, score: number): CorpusFinding {
  const [title, severity, firm, project, year, vulnClass, url, excerpt, attribution] = idx.docs[i]
  return { title, severity, firm, project, year, vulnClass, url, excerpt, attribution, score }
}

function toRef(f: CorpusFinding): CorpusRef {
  return { title: f.title, severity: f.severity, firm: f.firm, project: f.project, year: f.year, vulnClass: f.vulnClass, url: f.url }
}

/** Most similar past findings to the uploaded code, diversified by project and class. */
export async function matchCorpusFindings(code: string, max = 8): Promise<CorpusFinding[]> {
  const idx = await getIndex()
  if (!idx) return []
  const { order, score } = rankCode(idx, code)
  const perClass = new Map<string, number>()
  const projects = new Set<string>()
  const out: CorpusFinding[] = []
  for (const i of order) {
    const f = toFinding(idx, i, score.get(i) || 0)
    const proj = f.project.toLowerCase()
    if (projects.has(proj) || (perClass.get(f.vulnClass) || 0) >= 2) continue
    projects.add(proj)
    perClass.set(f.vulnClass, (perClass.get(f.vulnClass) || 0) + 1)
    out.push(f)
    if (out.length >= max) break
  }
  return out
}

/** "logic_accounting.balance_shares" → "Logic accounting · balance shares" */
export function vulnClassLabel(vulnClass: string): string {
  const [group, leaf] = vulnClass.split('.')
  const words = (s: string) => s.replace(/_/g, ' ')
  const g = words(group || vulnClass)
  return (g.charAt(0).toUpperCase() + g.slice(1)) + (leaf ? ` · ${words(leaf)}` : '')
}

/**
 * Attack-vector profile: the vulnerability classes that dominate past findings in code most
 * similar to the upload, weighted by similarity. This is the checklist the model must sweep.
 */
export async function attackVectorProfile(code: string, maxVectors = 10, pool = 300): Promise<CorpusVector[]> {
  const idx = await getIndex()
  if (!idx) return []
  const { order, score } = rankCode(idx, code)
  const top = order.slice(0, pool)
  if (!top.length) return []

  const agg = new Map<string, { weight: number; count: number; critical: number; high: number; medium: number; examples: CorpusFinding[]; projects: Set<string> }>()
  let total = 0
  for (const i of top) {
    const f = toFinding(idx, i, score.get(i) || 0)
    let a = agg.get(f.vulnClass)
    if (!a) agg.set(f.vulnClass, (a = { weight: 0, count: 0, critical: 0, high: 0, medium: 0, examples: [], projects: new Set() }))
    a.weight += f.score
    a.count++
    if (f.severity === 'critical') a.critical++
    else if (f.severity === 'high') a.high++
    else a.medium++
    const proj = f.project.toLowerCase()
    if (a.examples.length < 3 && !a.projects.has(proj)) {
      a.projects.add(proj)
      a.examples.push(f)
    }
    total += f.score
  }
  return [...agg.entries()]
    .sort((x, y) => y[1].weight - x[1].weight)
    .slice(0, maxVectors)
    .map(([vulnClass, a]) => ({
      vulnClass,
      label: vulnClassLabel(vulnClass),
      share: Math.round((a.weight / total) * 1000) / 10,
      count: a.count,
      critical: a.critical,
      high: a.high,
      medium: a.medium,
      examples: a.examples.map(toRef),
    }))
}

/** Past findings with the same root cause as a reported finding or lead (post-hoc corroboration). */
export async function precedentsFor(text: string, max = 3): Promise<CorpusRef[]> {
  const idx = await getIndex()
  if (!idx || !text.trim()) return []
  const { ranked, scores } = rank(idx, text, 40, 60)
  if (!ranked.length) return []
  // Drop weak tails: keep matches within 55% of the best score.
  const floor = scores[ranked[0]] * 0.55
  const projects = new Set<string>()
  const out: CorpusRef[] = []
  for (const i of ranked) {
    if (scores[i] < floor) break
    const f = toFinding(idx, i, scores[i])
    const proj = f.project.toLowerCase()
    if (projects.has(proj)) continue
    projects.add(proj)
    out.push(toRef(f))
    if (out.length >= max) break
  }
  return out
}
