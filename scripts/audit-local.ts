// OTISEC SENTINEL — local audit runner.
//
//   npm run audit:local -- <file-or-folder> [more paths] [options]
//
// Runs the same audit as www.otisec.live (same prompt, static features, Web3 Audit Corpus
// attack-vector profile and precedent) but on your machine:
//   1. Claude, through the Claude Code CLI logged into YOUR subscription (uses your Claude
//      plan's usage, no API key). Personal use only — never wire this into the website.
//   2. DeepSeek fallback (DEEPSEEK_API_KEY from the environment or .env) if Claude is not
//      installed, not logged in, out of usage, or fails.
// No 300 s Vercel limit applies here.
//
// Launched by scripts/audit-local.mjs, which bundles this file with esbuild.

import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { AuditError, callDeepSeek, deepSeekModel, finalizeAudit, prepareAudit, resolveDeepSeekKey, type PreparedAudit } from '../app/lib/auditEngine.server'
import { classifyFiles } from '../app/lib/scopeFilter'
import { buildMarkdownReport } from '../app/lib/export'
import type { Finding, Lead } from '../app/lib/data'

type Provider = 'auto' | 'claude' | 'deepseek'

interface Options {
  paths: string[]
  readme: string[]
  provider: Provider
  model?: string
  effort: 'medium' | 'high'
  out: string
  timeoutMin: number
  maxChars: number
  claudeBin: string
}

const HELP = `OTISEC SENTINEL — local audit (Claude first, DeepSeek fallback)

Usage:
  npm run audit:local -- <file-or-folder> [more paths] [options]

Options:
  --provider auto|claude|deepseek   auto (default): Claude, then DeepSeek if Claude can't run
  --model <name>                    Claude model alias or id (e.g. opus, sonnet). Default: your Claude Code default
  --effort medium|high              DeepSeek model choice (flash / v4-pro). Default: medium
  --readme <file>                   Extra protocol docs (repeatable). README* in a given folder is picked up automatically
  --out <dir>                       Report folder. Default: audit-reports/
  --timeout <minutes>               Per-provider timeout. Default: 30
  --max-chars <n>                   Truncate combined code beyond this. Default: 300000
  --claude-bin <path>               Claude Code executable. Default: "claude" on PATH (or $CLAUDE_BIN)
  -h, --help                        Show this help

Claude runs through the Claude Code CLI on your own subscription:
  install:  https://docs.claude.com/en/docs/claude-code/setup
  log in:   claude   (then /login, choose your Claude account)
`

function parseArgs(argv: string[]): Options {
  const o: Options = {
    paths: [], readme: [], provider: 'auto', effort: 'medium', out: 'audit-reports',
    timeoutMin: 30, maxChars: 300_000, claudeBin: process.env.CLAUDE_BIN || 'claude',
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const next = () => {
      const v = argv[++i]
      if (v === undefined) fail(`${a} needs a value`)
      return v
    }
    if (a === '-h' || a === '--help') { console.log(HELP); process.exit(0) }
    else if (a === '--provider') {
      const v = next()
      if (v !== 'auto' && v !== 'claude' && v !== 'deepseek') fail('--provider must be auto, claude or deepseek')
      o.provider = v
    }
    else if (a === '--model') o.model = next()
    else if (a === '--effort') o.effort = next() === 'high' ? 'high' : 'medium'
    else if (a === '--readme') o.readme.push(next())
    else if (a === '--out') o.out = next()
    else if (a === '--timeout') o.timeoutMin = Math.max(1, Number(next()) || 30)
    else if (a === '--max-chars') o.maxChars = Math.max(10_000, Number(next()) || 300_000)
    else if (a === '--claude-bin') o.claudeBin = next()
    else if (a.startsWith('-')) fail(`unknown option ${a} (see --help)`)
    else o.paths.push(a)
  }
  if (!o.paths.length) { console.log(HELP); process.exit(1) }
  return o
}

function fail(msg: string): never {
  console.error(`\n✗ ${msg}`)
  process.exit(1)
}

const log = (msg: string) => console.log(msg)

// ── Files ────────────────────────────────────────────────────────────────────

const SKIP_DIRS = new Set(['.git', 'node_modules', 'out', 'cache', 'artifacts', 'target', 'build', 'dist', '.next', 'coverage', 'typechain-types'])

function walk(dir: string, root: string, acc: { name: string; abs: string }[]) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') && entry.name !== '.') continue
    const abs = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(abs, root, acc)
    } else if (entry.isFile()) {
      // Name relative to the folder's parent, so it starts with the folder name — the same
      // shape as a browser folder upload, which the scope filter expects.
      acc.push({ name: relative(dirname(root), abs).split('\\').join('/'), abs })
    }
  }
}

function collect(o: Options) {
  const files: { name: string; abs: string }[] = []
  const readmes: string[] = []
  for (const p of o.paths) {
    const abs = resolve(p)
    if (!existsSync(abs)) fail(`not found: ${p}`)
    if (statSync(abs).isDirectory()) {
      walk(abs, abs, files)
      for (const f of readdirSync(abs)) if (/^readme/i.test(f) && statSync(join(abs, f)).isFile()) readmes.push(join(abs, f))
    } else {
      files.push({ name: basename(abs), abs })
    }
  }
  for (const r of o.readme) {
    if (!existsSync(r)) fail(`README not found: ${r}`)
    readmes.push(resolve(r))
  }

  // Files named explicitly on the command line are always in scope.
  const explicit = new Set(files.filter((f) => !f.name.includes('/')).map((f) => f.name))
  const scope = classifyFiles(files, explicit)
  const readme = readmes.map((r) => `--- [README: ${basename(r)}] ---\n${readFileSync(r, 'utf8')}`).join('\n\n')
  return { scope, readme }
}

// ── Providers ────────────────────────────────────────────────────────────────

class ProviderUnavailable extends Error {}

interface ClaudeRun { text: string; model: string; costUsd?: number; durationMs?: number }

/** One-shot, tool-less Claude Code run in an empty folder; prompt on stdin, JSON result on stdout. */
function runClaude(o: Options, prepared: PreparedAudit): Promise<ClaudeRun> {
  return new Promise((resolvePromise, reject) => {
    // Unset API keys so Claude Code bills your subscription login, not an API account.
    const env = { ...process.env }
    delete env.ANTHROPIC_API_KEY
    delete env.ANTHROPIC_AUTH_TOKEN

    // Empty scratch folder: no project files, CLAUDE.md or project settings for Claude to pick up.
    const cwd = mkdtempSync(join(tmpdir(), 'otisec-claude-'))
    const promptFile = join(cwd, 'system-prompt.txt')
    writeFileSync(promptFile, prepared.systemPrompt)

    const args = [
      '-p',
      '--output-format', 'json',
      '--system-prompt-file', promptFile,
      // Pure analysis: the code is already in the prompt, so disable every built-in tool…
      '--tools', '',
      // …and every MCP server (user, plugin and project configs are all skipped).
      '--strict-mcp-config',
      // Skip user-level settings (hooks, plugins) — the scratch folder has no project settings.
      // Login lives in the keychain/credentials store, not settings, so subscription auth still works.
      '--setting-sources', 'project',
      '--no-session-persistence',
    ]
    if (o.model) args.push('--model', o.model)
    let child
    try {
      child = spawn(o.claudeBin, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] })
    } catch (err) {
      reject(new ProviderUnavailable(`could not start "${o.claudeBin}": ${(err as Error).message}`))
      return
    }

    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => {
      child.kill('SIGTERM')
      reject(new Error(`Claude timed out after ${o.timeoutMin} min`))
    }, o.timeoutMin * 60_000)

    child.on('error', (err: NodeJS.ErrnoException) => {
      clearTimeout(timer)
      rmSync(cwd, { recursive: true, force: true })
      reject(new ProviderUnavailable(err.code === 'ENOENT'
        ? `Claude Code CLI not found ("${o.claudeBin}"). Install it and run \`claude\` once to log in.`
        : `could not start Claude Code: ${err.message}`))
    })
    child.stdout.on('data', (d: Buffer) => { stdout += d })
    child.stderr.on('data', (d: Buffer) => { stderr += d })
    child.on('close', (code: number | null) => {
      clearTimeout(timer)
      rmSync(cwd, { recursive: true, force: true })
      let res: any
      try { res = JSON.parse(stdout.trim().split('\n').pop() || '') } catch { /* not JSON */ }
      const message = String(res?.result ?? stderr ?? '').trim() || stdout.trim() || `exit code ${code}`
      const ok = res && res.is_error !== true && typeof res.result === 'string' && (res.subtype == null || res.subtype === 'success')
      if (!ok) {
        // Usage cap, auth or install problems → let auto mode fall back to DeepSeek.
        const unavailable = /usage limit|limit reached|rate.?limit|credit|log ?in|logged in|authenticat|unauthori[sz]ed|api key|invalid.*token|overloaded/i.test(message)
        const err = unavailable ? new ProviderUnavailable(message.slice(0, 400)) : new Error(`Claude run failed: ${message.slice(0, 400)}`)
        reject(err)
        return
      }
      const model = res.modelUsage ? Object.keys(res.modelUsage).join(', ') : (o.model || 'Claude Code default')
      resolvePromise({ text: String(res.result || ''), model, costUsd: res.total_cost_usd, durationMs: res.duration_ms })
    })

    child.stdin.on('error', () => { /* child exited early; handled in close */ })
    child.stdin.end(prepared.userPrompt)
  })
}

async function runDeepSeek(o: Options, prepared: PreparedAudit) {
  const { key } = resolveDeepSeekKey()
  if (!key) throw new ProviderUnavailable('DEEPSEEK_API_KEY is not set (environment or .env)')
  try {
    const text = await callDeepSeek(key, prepared.userPrompt, o.effort, o.timeoutMin * 60_000)
    return { text, model: deepSeekModel(o.effort) }
  } catch (err) {
    if (err instanceof Response) throw new Error(`DeepSeek: ${(await err.text().catch(() => '')).slice(0, 400) || `HTTP ${err.status}`}`)
    throw err
  }
}

// ── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  try { process.loadEnvFile?.('.env') } catch { /* no .env */ }
  const o = parseArgs(process.argv.slice(2))

  const { scope, readme } = collect(o)
  if (!scope.inScope.length) {
    fail(`no in-scope source files found (${scope.excluded.length} excluded as tests/mocks/tooling/docs). Name a file directly to force it in.`)
  }
  const files = [...scope.source, ...scope.interfaces]
  const code = files.map((f) => `// ===== FILE: ${f.name} =====\n${readFileSync(f.abs, 'utf8')}`).join('\n\n')
  log(`\nOTISEC SENTINEL — local audit`)
  log(`  scope     ${scope.source.length} source + ${scope.interfaces.length} interface files (${scope.excluded.length} excluded) · ${(code.length / 1000).toFixed(0)}k chars${code.length > o.maxChars ? ` → truncated to ${o.maxChars / 1000}k` : ''}`)
  if (readme) log(`  docs      ${readme.length.toLocaleString('en-US')} chars of README`)

  const label = o.paths.map((p) => basename(resolve(p))).join(', ')
  const claudePrepared = await prepareAudit({ code, filename: label, readme, maxChars: o.maxChars })
  // DeepSeek's context window is smaller than Claude's: rebuild at the website's 80k-char limit.
  const DEEPSEEK_MAX_CHARS = 80_000
  let deepseekPrepared: PreparedAudit | null = o.maxChars <= DEEPSEEK_MAX_CHARS || code.length <= DEEPSEEK_MAX_CHARS ? claudePrepared : null
  const preparedFor = async (p: Provider) => {
    if (p !== 'deepseek') return claudePrepared
    deepseekPrepared ??= await prepareAudit({ code, filename: label, readme, maxChars: DEEPSEEK_MAX_CHARS })
    return deepseekPrepared
  }
  const prepared = claudePrepared
  log(`  corpus    ${prepared.corpusIndexed.toLocaleString('en-US')} past findings · top vectors: ${prepared.corpusVectors.slice(0, 3).map((v) => v.label).join(', ') || 'none'}`)
  if (!prepared.corpusIndexed) log(`            (index empty — run: node scripts/build-findings-index.mjs)`)

  const order: Provider[] = o.provider === 'auto' ? ['claude', 'deepseek'] : [o.provider]
  let raw: { text: string; model: string; costUsd?: number } | null = null
  let used: PreparedAudit = claudePrepared
  let servedBy = ''
  for (const p of order) {
    const t0 = Date.now()
    log(`\n▶ ${p === 'claude' ? 'Claude (your subscription, via Claude Code)' : 'DeepSeek API'} — running… (can take several minutes)`)
    try {
      used = await preparedFor(p)
      if (p === 'deepseek' && used !== claudePrepared) log(`  (code truncated to ${DEEPSEEK_MAX_CHARS / 1000}k chars for DeepSeek's context window)`)
      raw = p === 'claude' ? await runClaude(o, used) : await runDeepSeek(o, used)
      servedBy = p === 'claude' ? 'Claude' : 'DeepSeek'
      log(`  done in ${Math.round((Date.now() - t0) / 1000)}s · ${raw.model}`)
      break
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      const canFallBack = order.indexOf(p) < order.length - 1
      log(`  ✗ ${msg}`)
      if (canFallBack) log(`  → falling back to DeepSeek`)
    }
  }
  if (!raw) fail('no provider produced a result')
  if (!raw.text.trim()) fail(`${servedBy} returned an empty response`)

  let result
  try {
    result = await finalizeAudit(raw.text, used)
  } catch (err) {
    const outDir = resolve(o.out)
    mkdirSync(outDir, { recursive: true })
    const rawFile = join(outDir, `raw-${Date.now()}.txt`)
    writeFileSync(rawFile, raw.text)
    fail(`${err instanceof AuditError ? err.message.slice(0, 200) : String(err)}\n  raw model output saved to ${rawFile}`)
  }

  // ── Reports
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const slug = label.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 60) || 'audit'
  const outDir = resolve(o.out)
  mkdirSync(outDir, { recursive: true })
  const base = join(outDir, `${slug}-${stamp}`)
  const findings = result.findings as Finding[]
  const leads = result.leads as Lead[]
  const md = buildMarkdownReport({ filename: label, findings, leads, soloditRefs: result.soloditRefs, corpus: result.corpus })
    .replace('**Findings:**', `**Engine:** ${servedBy} (${raw.model})  \n**Findings:**`)
  writeFileSync(`${base}.md`, md)
  writeFileSync(`${base}.json`, JSON.stringify({ ...result, servedBy, model: raw.model, files: files.map((f) => f.name) }, null, 2))

  // ── Summary
  const count = (s: string) => findings.filter((f) => f?.sev === s).length
  log(`\n━━ Result (${servedBy}) ━━`)
  log(`  ${count('CRITICAL')} critical · ${count('HIGH')} high · ${count('MEDIUM')} medium · ${count('LOW') + count('INFO')} low/info · ${leads.length} leads`)
  for (const f of findings) log(`  [${f.sev}] ${f.id}: ${f.title}${f.precedents?.length ? `  (${f.precedents.length} precedents)` : ''}`)
  for (const l of leads) log(`  [LEAD] ${l.title}${l.vector ? `  · ${l.vector}` : ''}`)
  if (raw.costUsd != null && servedBy === 'Claude') log(`  usage     counted against your Claude plan (API-equivalent ≈ $${raw.costUsd.toFixed(2)})`)
  log(`\n  report    ${base}.md`)
  log(`  data      ${base}.json\n`)
}

main().catch((err) => fail(err instanceof Error ? err.stack || err.message : String(err)))
