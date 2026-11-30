#!/usr/bin/env node
// Launcher for scripts/audit-local.ts: bundles it (and the shared app/lib engine) with the
// esbuild that ships with Vite, then runs it. See `npm run audit:local -- --help`.
import { existsSync, readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const INDEX = join(ROOT, 'app/data/findings-index.json')

// The corpus index is generated, not committed — build it on first use.
let docs = 0
try { docs = JSON.parse(readFileSync(INDEX, 'utf8')).docs?.length || 0 } catch { /* missing */ }
if (!docs) {
  console.log('[audit:local] building the Web3 Audit Corpus index (first run)…')
  spawnSync(process.execPath, [join(ROOT, 'scripts/build-findings-index.mjs')], { stdio: 'inherit', env: { ...process.env, FINDINGS_INDEX_SKIP: '' } })
}

const outfile = join(ROOT, 'node_modules/.cache/otisec/audit-local.mjs')
await build({
  entryPoints: [join(ROOT, 'scripts/audit-local.ts')],
  outfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  packages: 'external',
  // The corpus index is loaded at runtime from app/data, not inlined into the bundle.
  plugins: [{
    name: 'external-corpus-index',
    setup(b) {
      b.onResolve({ filter: /findings-index\.json$/ }, () => ({ path: pathToFileURL(INDEX).href, external: true }))
    },
  }],
  logLevel: 'warning',
})
if (!existsSync(outfile)) process.exit(1)
await import(pathToFileURL(outfile).href)
