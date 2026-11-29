// Retrieval over the Web3 Audit Corpus (Dickson Wu, https://github.com/DicksonWu654/web3-audit-corpus).
// The index (app/data/findings-index.json) is generated at build time by
// scripts/build-findings-index.mjs and is not committed — finding text stays the copyright
// of the publishing audit firms; metadata/annotations are CC BY 4.0.
//
// Ranking: BM25 over each finding's title (weighted x3), vulnerability class and body
// excerpt, queried with the distinctive identifiers in the uploaded code (camelCase split).
// Results are diversified so one bug class or one project can't fill the whole list.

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
  indexPromise ??= loadIndex()
  return (await indexPromise)?.docs.length ?? 0
}

export async function matchCorpusFindings(code: string, max = 8): Promise<CorpusFinding[]> {
  indexPromise ??= loadIndex()
  const idx = await indexPromise
  if (!idx) return []
  const N = idx.docs.length

  // Query terms: distinctive code tokens, weighted by IDF × log(1 + frequency in code).
  const codeTf = new Map<string, number>()
  for (const t of tokenize(code)) codeTf.set(t, (codeTf.get(t) || 0) + 1)
  const terms: { t: string; w: number; idf: number }[] = []
  for (const [t, c] of codeTf) {
    const p = idx.postings.get(t)
    if (!p || p.doc.length > N * 0.15 || p.doc.length < 2) continue
    const idf = Math.log(1 + (N - p.doc.length + 0.5) / (p.doc.length + 0.5))
    terms.push({ t, idf, w: idf * Math.log(1 + c) })
  }
  terms.sort((a, b) => b.w - a.w)
  const query = terms.slice(0, 60)
  if (!query.length) return []

  const k1 = 1.2
  const b = 0.75
  const scores = new Float32Array(N)
  for (const { t, idf } of query) {
    const qw = Math.log(1 + (codeTf.get(t) || 1))
    const p = idx.postings.get(t)!
    for (let j = 0; j < p.doc.length; j++) {
      const d = p.doc[j]
      const tf = p.tf[j]
      scores[d] += qw * idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * idx.docLen[d]) / idx.avgLen)))
    }
  }

  const ranked: number[] = []
  for (let i = 0; i < N; i++) if (scores[i] > 0) ranked.push(i)
  ranked.sort((a, c) => scores[c] - scores[a])

  const perClass = new Map<string, number>()
  const projects = new Set<string>()
  const out: CorpusFinding[] = []
  for (const i of ranked.slice(0, 400)) {
    const [title, severity, firm, project, year, vulnClass, url, excerpt, attribution] = idx.docs[i]
    const proj = project.toLowerCase()
    if (projects.has(proj) || (perClass.get(vulnClass) || 0) >= 2) continue
    projects.add(proj)
    perClass.set(vulnClass, (perClass.get(vulnClass) || 0) + 1)
    out.push({ title, severity, firm, project, year, vulnClass, url, excerpt, attribution, score: scores[i] })
    if (out.length >= max) break
  }
  return out
}
