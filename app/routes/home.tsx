import { useState, useCallback, useRef, useMemo } from 'react'
import { useDropzone } from 'react-dropzone'
import {
  AlertTriangle, Anchor, BarChart3, Check, ChevronDown, ChevronRight, ClipboardCheck, Copy,
  ExternalLink, FileText, FolderOpen, Scale, Search, Upload, X, Zap,
} from 'lucide-react'
import FindingCard from '@/components/FindingCard'
import { ProgressBar } from '@/components/ProgressBar'
import { Markdown } from '@/components/Markdown'
import { PROB_MODELS, AAVE_CHECKLIST, VULN_MATRIX, DEMO_FINDINGS, CHAINLIGHT_INSIGHTS, Finding, Lead, SoloditRef, CorpusSummary } from '@/lib/data'
import { AttackVectorProfile, CorpusPrecedents, vectorLabel } from '@/components/CorpusPanels'
import { requireAuth } from '@/lib/session.server'
import { savePastReport } from '@/lib/reports'
import { AnimatedText } from '@/components/AnimatedText'
import { FloatingParticles } from '@/components/FloatingParticles'
import { SiteNav } from '@/components/SiteNav'
import { SiteFooter } from '@/components/SiteFooter'
import { PastReportsList } from '@/components/PastReportsList'
import { ExportButtons } from '@/components/ExportButtons'
import { FileTree } from '@/components/FileTree'
import { AUDIT_CHAR_LIMIT, classifyFiles, classifyPath } from '@/lib/scopeFilter'
import { openQuoteDrawer } from '@/lib/quote'
import {
  HERO_METRICS, GATES, PROTOCOL_STRIP, FEATURED_REPORTS, CAPABILITIES, SELF_SERVE_FEATURES, RETAINER_FEATURES,
} from '@/lib/sentinelContent'
import JSZip from 'jszip'
import type { Route } from './+types/home'

export function meta(_: Route.MetaArgs) {
  return [
    { title: 'OTISEC SENTINEL · Institutional Smart Contract Security & V2.2 Workbench' },
    { name: 'description', content: 'Institutional-grade smart contract security: a 12-lens business-logic sweep with mandatory 4-gate validation, Foundry PoCs, Bayesian risk scoring and full manual audit retainers.' },
  ]
}

/** Dependency, build and system files that are never worth listing. */
const SKIPPED_PATH = /(^|\/)(\.git|node_modules|target|build|__MACOSX)\/|(^|\/)\.DS_Store$/

/** Path within the chosen folder. Browsers keep it separate from `name`, which is only the last part. */
const uploadPath = (file: File) =>
  (file.webkitRelativePath || (file as File & { path?: string }).path || file.name).replace(/^(\.?\/)+/, '')

/** Files ticked by default: contract sources and interfaces, or everything if there are none. */
function recommendedPaths(files: File[]): string[] {
  const inScope = files.filter(f => classifyPath(f.name) !== 'excluded')
  return (inScope.length > 0 ? inScope : files).map(f => f.name)
}

const fileHeader = (name: string) => `// ===== FILE: ${name} =====\n`

async function processUploadedFiles(rawFiles: File[]): Promise<{ codeFiles: File[]; readmeText: string }> {
  const codeFiles: File[] = []
  let readmeText = ''

  const SUPPORTED_EXTS = new Set([
    'sol', 'rs', 'go', 'move', 'vy', 'cairo', 'ts', 'js', 'py', 'c', 'cpp', 'h', 'hpp', 'txt'
  ])

  for (const rawFile of rawFiles) {
    const nameLower = rawFile.name.toLowerCase()

    // 1. Unpack ZIP Archives
    if (nameLower.endsWith('.zip')) {
      try {
        const zip = await JSZip.loadAsync(rawFile)
        for (const relativePath of Object.keys(zip.files)) {
          const zipEntry = zip.files[relativePath]
          if (zipEntry.dir) continue

          if (SKIPPED_PATH.test(relativePath)) continue

          const baseName = relativePath.split('/').pop() || ''
          const baseNameLower = baseName.toLowerCase()
          const ext = baseNameLower.split('.').pop() || ''

          // Ingest README inside zip
          if (baseNameLower === 'readme.md' || baseNameLower === 'readme.txt' || baseNameLower === 'readme') {
            const content = await zipEntry.async('string')
            readmeText += `\n\n--- [ZIP README: ${relativePath}] ---\n${content}`
            continue
          }

          // Ingest supported code files inside zip
          if (SUPPORTED_EXTS.has(ext)) {
            const blob = await zipEntry.async('blob')
            const zipFile = new File([blob], relativePath, { type: 'text/plain' })
            codeFiles.push(zipFile)
          }
        }
      } catch (err) {
        console.error('Failed to unpack zip file:', err)
      }
      continue
    }

    // 2. Handle standalone files, folder contents & READMEs
    const path = uploadPath(rawFile)
    if (SKIPPED_PATH.test(path)) continue
    const ext = nameLower.split('.').pop() || ''
    if (nameLower.startsWith('readme')) {
      const txt = await rawFile.text()
      readmeText += `\n\n--- [README: ${path}] ---\n${txt}`
    } else if (SUPPORTED_EXTS.has(ext) || ext === 'md') {
      codeFiles.push(new File([rawFile], path, { type: rawFile.type }))
    }
  }

  return { codeFiles, readmeText: readmeText.trim() }
}

export async function loader({ request }: Route.LoaderArgs) {
  await requireAuth(request)
  return null
}

type Tab = 'audit' | 'prob' | 'aave' | 'matrix' | 'insights' | 'score' | 'history'
type Proto = 'lending' | 'dex' | 'bridge' | 'staking' | 'derivatives' | 'nft'

const PHASES = [
  'X-Ray: protocol profiling & threat model',
  'Building context & architecture map',
  'Symmetry-Sniper: paired-operation analysis',
  'Hunting business logic vulnerabilities',
  'Extracting invariants & Foundry PoC',
  'Fizz: generating fuzzing invariant properties',
  'Scoring code maturity (9 categories)',
  'Synthesizing & deduplicating findings',
]

const PROTOS: { k: Proto; label: string; icon: string }[] = [
  { k: 'lending', label: 'Lending', icon: '💰' },
  { k: 'dex', label: 'DEX / AMM', icon: '🔄' },
  { k: 'bridge', label: 'Bridge', icon: '🌉' },
  { k: 'staking', label: 'Staking', icon: '🔒' },
  { k: 'derivatives', label: 'Perps', icon: '📊' },
  { k: 'nft', label: 'NFT', icon: '🖼️' },
]

// Every one of the 17 probability models (app/lib/data.ts PROB_MODELS) is mapped to exactly
// one scoring dimension below, so each model has a concrete say in the overall risk score —
// not just Bayesian. When a live audit has findings, each dimension's score is recomputed
// from the findings whose "prob" tags fall in that dimension's model list (see scoreDims below);
// in demo mode it falls back to these baseline values.
const SCORE_DIMS: { l: string; v: number; models: string[] }[] = [
  { l: 'Oracle Safety', v: 84, models: ['Log-Normal', 'Exponential'] },
  { l: 'Access Control', v: 78, models: ['Game Theory', 'Binomial'] },
  { l: 'Reentrancy Guards', v: 88, models: ['Markov Chain', 'Kalman Filter', 'Hidden Markov Model'] },
  { l: 'Arithmetic Safety', v: 85, models: ['Normal / Gaussian', 'Beta Distribution'] },
  { l: 'Flash Loan Risk', v: 74, models: ['Poisson Process', 'Monte Carlo', 'Copula Models'] },
  { l: 'Liquidation Logic', v: 80, models: ['Weibull Distribution', 'Queueing Theory'] },
  { l: 'Token Integration', v: 76, models: ['Bayesian Inference', 'Geometric'] },
  { l: 'Governance Risk', v: 82, models: ['Pareto / Power Law'] },
]

const SEV_SCORE_WEIGHT: Record<string, number> = { CRITICAL: 22, HIGH: 15, MEDIUM: 9, LOW: 4, INFO: 1 }

export default function Home() {
  const [tab, setTab] = useState<Tab>('audit')
  const [proto, setProto] = useState<Proto>('lending')
  const [files, setFiles] = useState<File[]>([])
  const [findings, setFindings] = useState<Finding[]>([])
  const [leads, setLeads] = useState<Lead[]>([])
  const [soloditRefs, setSoloditRefs] = useState<SoloditRef[]>([])
  const [corpus, setCorpus] = useState<CorpusSummary | null>(null)
  const [running, setRunning] = useState(false)
  const [phase, setPhase] = useState(-1)
  const [progress, setProgress] = useState(0)
  const [progressLabel, setProgressLabel] = useState('')
  const [isLive, setIsLive] = useState(false)
  const [auditMeta, setAuditMeta] = useState('')
  const [apiError, setApiError] = useState('')
  const [detectedProtocol, setDetectedProtocol] = useState('')
  const [hasRun, setHasRun] = useState(false)
  const [modelSearch, setModelSearch] = useState('')
  const [openModels, setOpenModels] = useState<Record<string, boolean>>({})
  const [checkedItems, setCheckedItems] = useState<Record<string, boolean>>({})
  const [matrixFilter, setMatrixFilter] = useState<'all' | 'High' | 'Medium' | 'Low'>('all')
  const [openAaveSecs, setOpenAaveSecs] = useState<Record<number, boolean>>({})
  const findingsRef = useRef<HTMLDivElement>(null)

  const [effort, setEffort] = useState<'medium' | 'high'>('high')
  // Paths ticked in the file tree — exactly what the audit sends.
  const [selected, setSelected] = useState<Set<string>>(new Set())
  // Names from the last live run, so its exports stay correct if the ticks change afterwards.
  const [auditedNames, setAuditedNames] = useState('')
  const folderInputRef = useRef<HTMLInputElement>(null)
  const [readmeText, setReadmeText] = useState<string>('')
  const [showReadmePreview, setShowReadmePreview] = useState<boolean>(false)

  const addFiles = useCallback(async (rawFiles: File[]) => {
    const { codeFiles, readmeText: extractedReadme } = await processUploadedFiles(rawFiles)
    setFiles(prev => {
      const names = new Set(prev.map(f => f.name))
      return [...prev, ...codeFiles.filter(f => !names.has(f.name))]
    })
    setSelected(prev => new Set([...prev, ...recommendedPaths(codeFiles)]))
    if (extractedReadme) {
      setReadmeText(prev => (prev ? `${prev}\n\n${extractedReadme}` : extractedReadme))
    }
  }, [])

  const onDrop = useCallback((accepted: File[], fileRejections: any[]) =>
    addFiles([...accepted, ...fileRejections.map(r => r.file)]), [addFiles])

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: {
      'application/zip': ['.zip'],
      'application/x-zip-compressed': ['.zip'],
      'application/x-zip': ['.zip'],
      'application/octet-stream': ['.zip'],
      'application/zip-compressed': ['.zip'],
      'text/plain': ['.sol', '.rs', '.go', '.move', '.vy', '.cairo', '.ts', '.js', '.py', '.txt', '.md', '.json'],
      'text/markdown': ['.md'],
      'text/x-solidity': ['.sol'],
    },
    multiple: true,
  })

  const setIncluded = (paths: string[], include: boolean) => setSelected(prev => {
    const next = new Set(prev)
    for (const path of paths) include ? next.add(path) : next.delete(path)
    return next
  })

  const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

  const setPhaseProgress = (p: number, pct: number) => {
    setPhase(p)
    setProgress(pct)
    setProgressLabel(PHASES[p] || 'Complete')
  }

  async function runAudit(demoProto?: Proto) {
    if (running) return
    const targetProto = demoProto || proto
    const isDemo = !files.length || !!demoProto
    if (demoProto) { setProto(demoProto); setFiles([]); setSelected(new Set()); setReadmeText('') }
    const fileNames = selectedFiles.map(f => f.name).join(', ')
    if (!isDemo) setAuditedNames(fileNames)

    setRunning(true)
    setHasRun(true)
    setApiError('')
    setFindings([])
    setLeads([])
    setSoloditRefs([])
    setCorpus(null)
    setTab('audit')

    let liveFindingsResult: Finding[] | null = null
    let liveLeadsResult: Lead[] = []
    let liveSoloditResult: SoloditRef[] = []
    let liveCorpusResult: CorpusSummary | null = null
    let liveAuditFailed = false

    if (!isDemo && files.length > 0) {
      // Live mode: run real pipeline
      for (let i = 0; i < PHASES.length; i++) {
        setPhaseProgress(i, Math.round(10 + i * 18))
        if (i === 1) {
          // Call API on phase 2
          try {
            const allCode = await Promise.all(selectedFiles.map(async f => fileHeader(f.name) + await f.text()))
            const combinedCode = allCode.join('\n\n')

            const res = await fetch('/api/audit', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                code: combinedCode,
                filename: fileNames,
                readme: readmeText,
                effort,
              }),
            })

            const data = await res.json()
            if (!res.ok || data.error) {
              // Genuine API/network failure — show error banner and DO NOT fall back to demo findings
              setApiError(data.error || `HTTP ${res.status}`)
              liveAuditFailed = true
              liveFindingsResult = []
            } else if (Array.isArray(data.findings)) {
              // Valid response — even an empty array is a real result ("clean contract")
              liveFindingsResult = data.findings
              liveLeadsResult = Array.isArray(data.leads) ? data.leads : []
              liveSoloditResult = Array.isArray(data.soloditRefs) ? data.soloditRefs : []
              liveCorpusResult = data.corpus && Array.isArray(data.corpus.vectors) ? data.corpus : null
              if (data.protocolType) {
                setDetectedProtocol(data.protocolType)
              }
            }
          } catch (err: unknown) {
            setApiError(`Network error: ${err instanceof Error ? err.message : 'Unknown'}`)
            liveAuditFailed = true
            liveFindingsResult = []
          }
          await sleep(300)
        } else {
          await sleep(400)
        }
        setPhaseProgress(i, Math.round(18 + (i + 1) * 16))
      }
    } else {
      // Demo mode: animate pipeline
      for (let i = 0; i < PHASES.length; i++) {
        setPhaseProgress(i, Math.round(10 + i * 18))
        await sleep(450)
      }
    }

    setProgress(100)
    setProgressLabel('Complete')
    setPhase(5)

    // In demo mode: use DEMO_FINDINGS.
    // In live mode (isDemo === false): use live findings if successful, or [] if failed (NEVER fall back to demo).
    const live = !isDemo
    const finalFindings = live ? (liveFindingsResult || []) : (DEMO_FINDINGS[targetProto] || DEMO_FINDINGS.lending)
    setFindings(finalFindings)
    setLeads(live ? liveLeadsResult : [])
    setSoloditRefs(live ? liveSoloditResult : [])
    setCorpus(live ? liveCorpusResult : null)
    setIsLive(live)

    const src = live ? fileNames : `demo: ${targetProto}`
    setAuditMeta(live && liveAuditFailed ? `Audit failed · ${src}` : `${finalFindings.length} findings · ${src}`)
    setRunning(false)

    // Only real, successful audits get saved to Past Reports.
    if (live && !liveAuditFailed) {
      savePastReport({
        filename: fileNames || 'unknown',
        findings: finalFindings,
        leads: liveLeadsResult,
        soloditRefs: liveSoloditResult,
        corpus: liveCorpusResult,
      })
    }
    findingsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  // Sources first, then interfaces: the audit reads files in this order until it hits its limit.
  const scope = useMemo(() => classifyFiles(files), [files])
  const selectedFiles = useMemo(
    () => [...scope.inScope, ...scope.excluded].filter(f => selected.has(f.name)),
    [scope, selected],
  )
  // Bytes stand in for characters, which is close enough for source code.
  const { selectedChars, cutOff } = useMemo(() => {
    let total = 0
    let cut = 0
    for (const f of selectedFiles) {
      total += fileHeader(f.name).length + f.size + 2
      if (total - 2 > AUDIT_CHAR_LIMIT) cut++
    }
    return { selectedChars: total, cutOff: cut }
  }, [selectedFiles])

  const sevCounts = findings.reduce((acc, f) => {
    const s = f.sev || 'INFO'
    acc[s] = (acc[s] || 0) + 1
    return acc
  }, {} as Record<string, number>)

  const filteredModels = PROB_MODELS.filter(m =>
    !modelSearch ||
    m.name.toLowerCase().includes(modelSearch.toLowerCase()) ||
    m.apps.join(' ').toLowerCase().includes(modelSearch.toLowerCase()) ||
    (m.aave || '').toLowerCase().includes(modelSearch.toLowerCase())
  )

  const totalAaveItems = AAVE_CHECKLIST.reduce((a, s) => a + s.items.length, 0)
  const checkedCount = Object.values(checkedItems).filter(Boolean).length

  const filteredMatrix = matrixFilter === 'all'
    ? VULN_MATRIX
    : VULN_MATRIX.filter(v => v.s === matrixFilter)

  // Recompute each dimension from live findings' "prob" tags so every one of the 17
  // probability models genuinely contributes to the score when it fires on a real finding.
  const scoreDims = (isLive && findings.length > 0)
    ? SCORE_DIMS.map(dim => {
      const hits = findings.filter(f => (f.prob || []).some(p => dim.models.includes(p)))
      const deduction = hits.reduce((sum, f) => sum + (SEV_SCORE_WEIGHT[f.sev] || 5) * ((f.confidence ?? 70) / 100), 0)
      return { ...dim, v: Math.max(5, Math.round(92 - deduction)) }
    })
    : SCORE_DIMS
  const overall = Math.round(scoreDims.reduce((a, d) => a + d.v, 0) / scoreDims.length)

  // ── Presentation-only state (V2.2 layout) ──
  const [matrixQuery, setMatrixQuery] = useState('')
  const [reportKey, setReportKey] = useState<string | null>(null)
  const [toast, setToast] = useState('')
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const showToast = (msg: string) => {
    setToast(msg)
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(''), 3200)
  }

  const queriedMatrix = matrixQuery
    ? filteredMatrix.filter(v => [v.n, v.swc, v.dasp, v.prob, v.aave, v.det, v.precedent || ''].join(' ').toLowerCase().includes(matrixQuery.toLowerCase()))
    : filteredMatrix

  // Four-gate stepper mirrors the real pipeline: gates advance with the phase index while running,
  // all pass when the audit returns, and halt if the API call failed.
  const gatesPassed = running ? Math.min(4, Math.floor((phase + 1) / 2)) : 0
  const gateState = (i: number): 'READY' | 'QUEUED' | 'RUNNING' | 'PASSED' | 'HALTED' => {
    if (running) return i < gatesPassed ? 'PASSED' : i === gatesPassed ? 'RUNNING' : 'QUEUED'
    if (!hasRun) return 'READY'
    return apiError ? 'HALTED' : 'PASSED'
  }
  const gateStatusText = running
    ? `Running 12-agent sweep · ${progressLabel || 'initialising'}`
    : !hasRun
      ? 'All 4 Gates Ready · Zero False-Positive Filter'
      : apiError
        ? 'Pipeline halted — see error below'
        : `4/4 Validation Gates Applied · ${findings.length} finding${findings.length === 1 ? '' : 's'} survived`

  // Lead finding panel: the top real finding after a run, or a clearly-labelled sample before one.
  const isSample = !hasRun
  const lead: Finding | null = findings[0] ?? (hasRun ? null : DEMO_FINDINGS.lending[0])
  const leadPoc = (lead?.poc || '').replace(/```[a-zA-Z]*\n?/g, '').trim()

  const copyPoc = async () => {
    try {
      await navigator.clipboard.writeText(leadPoc)
    } catch {
      const ta = document.createElement('textarea')
      ta.value = leadPoc
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      document.body.removeChild(ta)
    }
    showToast('Foundry PoC copied to clipboard')
  }

  const report = FEATURED_REPORTS.find(r => r.key === reportKey) || null

  const TABS: { key: Tab; label: string; count?: number }[] = [
    { key: 'audit', label: 'Audit Engine', count: findings.length || undefined },
    { key: 'prob', label: 'Probability Models', count: 17 },
    { key: 'aave', label: 'Aave Checklist', count: totalAaveItems },
    { key: 'matrix', label: 'Vuln Matrix', count: VULN_MATRIX.length },
    { key: 'insights', label: 'ChainLight 2024' },
    { key: 'score', label: 'Bayesian Risk Score' },
    { key: 'history', label: 'History' },
  ]

  return (
    <div className="min-h-screen flex flex-col bg-[#F4F6F9] text-[#0B1F3A]">
      <SiteNav />

      {toast && (
        <div className="fixed bottom-5 right-5 z-50 pointer-events-none">
          <div className="flex items-center gap-2.5 px-4 py-3 rounded-xl bg-[#0B1F3A] border border-[#FBBF24]/50 font-mono text-xs text-white shadow-xl">
            <span className="w-2 h-2 rounded-full bg-[#10B981]" /><span>{toast}</span>
          </div>
        </div>
      )}

      <main id="top" className="relative bg-ledger-grid hero-ambient">

        {/* ══ HERO + WORKBENCH ══ */}
        <section className="relative pt-10 pb-16 sm:pt-14 sm:pb-20 px-4 sm:px-6 lg:px-8 border-b border-[#D8E0EA]">
          <FloatingParticles className="inset-x-0 top-0 h-[720px] max-h-full" />
          <div className="relative max-w-6xl mx-auto">
            <div className="text-center max-w-4xl mx-auto mb-10">
              <div className="inline-flex flex-wrap items-center justify-center gap-2 px-4 py-1.5 rounded-full bg-white border border-[#D8E0EA] shadow-sm mb-5">
                <span className="w-2 h-2 rounded-full bg-[#059669] animate-pulse-live" />
                <span className="font-mono text-[11px] font-bold tracking-wider uppercase text-[#0B1F3A]">
                  Institutional Security Assurance · Thragg-Oti Engine V2.2
                </span>
              </div>
              <h1 className="font-display font-semibold text-4xl sm:text-5xl lg:text-[58px] tracking-tight text-[#0B1F3A] leading-[1.08] mb-4">
                <AnimatedText>Institutional-Grade Smart Contract Security.</AnimatedText>
                <span className="block italic font-medium text-[#B45309] mt-1"><AnimatedText startIndex={4}>Validated Like an Attacker.</AnimatedText></span>
              </h1>
              <p className="max-w-2xl mx-auto text-sm sm:text-base text-[#334155] leading-relaxed">
                A <strong className="text-[#0B1F3A] font-semibold">12-lens business-logic sweep</strong> with{' '}
                <strong className="text-[#059669] font-semibold">mandatory 4-gate validation</strong> — every finding survives
                attack-execution, reachability, trigger, and impact verification before shipping to your risk committee.
              </p>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6">
              {HERO_METRICS.map(m => (
                <div key={m.label} className="rounded-xl bg-white border border-[#D8E0EA] shadow-ledger px-4 py-3.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className={`font-mono font-bold text-xl sm:text-2xl ${m.tone === 'signal' ? 'text-[#059669]' : m.tone === 'bullion' ? 'text-[#B45309]' : 'text-[#0B1F3A]'}`}>{m.value}</div>
                    <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#475569]">
                      {m.label} {'note' in m && <span className="text-[#B45309]">{m.note}</span>}
                    </div>
                  </div>
                  <div className={`w-8 h-8 shrink-0 rounded-lg border flex items-center justify-center font-mono font-bold text-[10px] ${
                    m.tone === 'signal' ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#059669]'
                      : m.tone === 'bullion' ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]'
                        : m.tone === 'rose' ? 'bg-[#FFF1F2] border-[#FECDD3] text-[#BE123C]'
                          : 'bg-[#F4F6F9] border-[#D8E0EA] text-[#0B1F3A]'}`}>{m.chip}</div>
                </div>
              ))}
            </div>

            {/* WORKBENCH CARD */}
            <div id="workbench" className="scroll-mt-24 rounded-2xl bg-white border border-[#D8E0EA] shadow-workbench overflow-hidden">
              <div className="bg-[#0B1F3A] border-b border-[#1E3A5F] px-3 sm:px-6 pt-3 flex flex-col lg:flex-row lg:items-center justify-between gap-2">
                <div className="flex items-center gap-1 overflow-x-auto" role="tablist">
                  {TABS.map(t => (
                    <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)}
                      className={`flex items-center gap-2 px-3.5 py-3 text-xs border-b-2 whitespace-nowrap transition-all cursor-pointer ${
                        tab === t.key ? 'border-[#FBBF24] text-white font-bold' : 'border-transparent text-[#CBD5E1] hover:text-white font-medium'}`}>
                      <span>{t.label}</span>
                      {t.count !== undefined && <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-white">{t.count}</span>}
                    </button>
                  ))}
                </div>
                <div className="hidden 2xl:flex items-center gap-2 pb-2 font-mono text-[11px] text-[#E2E8F0] whitespace-nowrap">
                  <span className={`w-2 h-2 rounded-full ${running ? 'bg-[#FBBF24] animate-pulse-live' : 'bg-[#10B981]'}`} />
                  <span>{running ? 'DEEPSEEK + 12-LENS ORCHESTRATOR RUNNING' : 'DEEPSEEK + 12-LENS ORCHESTRATOR READY'}</span>
                </div>
              </div>

              {/* ── TAB: AUDIT ENGINE ── */}
              {tab === 'audit' && (
                <div className="p-5 sm:p-8">
                  <div className="max-w-4xl mx-auto">
                    <div {...getRootProps()}
                      className={`dropzone-dashed ${isDragActive ? 'drag-over' : ''} rounded-2xl p-6 sm:p-8 bg-[#F4F6F9] cursor-pointer flex flex-col lg:flex-row items-center justify-between gap-5`}>
                      <input {...getInputProps()} />
                      <div className="flex items-center gap-4 text-left">
                        <div className="w-12 h-12 rounded-xl bg-[#0B1F3A] flex items-center justify-center shrink-0 text-[#FBBF24]">
                          <Upload className="w-6 h-6" />
                        </div>
                        <div>
                          <div className="font-display font-bold text-base sm:text-lg text-[#0B1F3A]">
                            {files.length > 0
                              ? `${selectedFiles.length} of ${files.length} file${files.length === 1 ? '' : 's'} selected`
                              : isDragActive ? 'Drop to add files' : 'Drop .zip archive or .sol .move .vy .rs .go files'}
                          </div>
                          <div className="text-xs sm:text-sm text-[#475569] mt-0.5">
                            {files.length > 0 ? 'Drop or browse to add more' : 'Automatic protocol discovery & scope filtering — or click to browse'}
                          </div>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-center gap-1.5 shrink-0">
                        {['.sol', '.move', '.vy', '.rs', '.go', '.zip'].map(e => (
                          <span key={e} className="font-mono text-xs font-semibold px-2.5 py-1 rounded-lg bg-white text-[#0B1F3A] border border-[#D8E0EA]">{e}</span>
                        ))}
                      </div>
                    </div>

                    <div className="mt-2 text-center">
                      <input ref={folderInputRef} type="file" hidden {...{ webkitdirectory: '' }}
                        onChange={e => { addFiles([...(e.target.files ?? [])]); e.target.value = '' }} />
                      <button type="button" disabled={running} onClick={() => folderInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-[#475569] hover:text-[#B45309] cursor-pointer disabled:opacity-50">
                        <FolderOpen className="w-3.5 h-3.5" /> Or choose a whole folder
                      </button>
                    </div>

                    {/* File picker */}
                    {files.length > 0 && (
                      <div className="mt-4 rounded-xl border border-[#D8E0EA] bg-white p-4">
                        <div className="flex items-center flex-wrap gap-x-3 gap-y-2 font-mono text-[11px] text-[#475569]">
                          <strong className="text-xs text-[#0B1F3A]">Choose files to audit</strong>
                          <span>{Math.ceil(selectedChars / 1000)}k of {AUDIT_CHAR_LIMIT / 1000}k characters</span>
                          <div className="ml-auto flex flex-wrap gap-3">
                            {([
                              ['Recommended', () => setSelected(new Set(recommendedPaths(files)))],
                              ['All', () => setSelected(new Set(files.map(f => f.name)))],
                              ['None', () => setSelected(new Set())],
                            ] as [string, () => void][]).map(([label, choose]) => (
                              <button key={label} type="button" disabled={running} onClick={choose} className="hover:text-[#B45309] cursor-pointer disabled:opacity-50">{label}</button>
                            ))}
                            <button type="button" disabled={running} onClick={() => { setFiles([]); setSelected(new Set()); setReadmeText('') }}
                              className="hover:text-[#BE123C] cursor-pointer disabled:opacity-50">Clear</button>
                          </div>
                        </div>
                        <div className="mt-3 max-h-80 overflow-y-auto rounded-lg bg-[#F4F6F9] border border-[#D8E0EA] p-2">
                          <FileTree files={files} selected={selected} onChange={setIncluded} disabled={running} />
                        </div>
                        {cutOff > 0 && (
                          <p role="status" className="mt-3 flex items-start gap-2 rounded-lg bg-[#FFFBEB] border border-[#FDE68A] px-3 py-2 text-xs text-[#92400E]">
                            <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                            <span>
                              Too much code for one audit: {cutOff} of the {selectedFiles.length} selected file{selectedFiles.length === 1 ? '' : 's'} won't be read in full.
                              {selectedFiles.length > 1 && ' Untick some and audit them in a separate run.'}
                            </span>
                          </p>
                        )}
                      </div>
                    )}

                    {readmeText && (
                      <div className="mt-3 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] px-4 py-2.5">
                        <div className="flex items-center justify-between gap-3">
                          <span className="font-mono text-[11px] font-semibold text-[#047857]">
                            <FileText className="inline w-3.5 h-3.5 mr-1.5 -mt-0.5" />
                            README guidance ingested ({readmeText.split(/\s+/).length} words)
                          </span>
                          <button type="button" onClick={() => setShowReadmePreview(v => !v)} className="font-mono text-[11px] text-[#059669] underline">
                            {showReadmePreview ? 'Hide' : 'View guidance'}
                          </button>
                        </div>
                        {showReadmePreview && (
                          <pre className="mt-2 max-h-36 overflow-y-auto font-mono text-[11px] text-[#334155] whitespace-pre-wrap bg-white p-2 rounded-md border border-[#D8E0EA]">
                            {readmeText.slice(0, 1500)}{readmeText.length > 1500 ? '…' : ''}
                          </pre>
                        )}
                      </div>
                    )}

                    {/* Controls */}
                    <div className="mt-6 flex flex-col lg:flex-row items-center justify-between gap-4 p-4 rounded-2xl bg-[#F4F6F9] border border-[#D8E0EA]">
                      <div className="flex flex-col sm:flex-row items-center gap-2 sm:gap-3">
                        <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#334155]">Reasoning Effort:</span>
                        <div className="inline-flex rounded-xl bg-white p-1 border border-[#D8E0EA]">
                          {(['medium', 'high'] as const).map(lvl => (
                            <button key={lvl} type="button" disabled={running} onClick={() => setEffort(lvl)}
                              className={`px-3.5 py-1 rounded-lg font-mono text-xs transition-all cursor-pointer disabled:cursor-default ${
                                effort === lvl ? 'font-bold bg-[#0B1F3A] text-white' : 'font-medium text-[#475569] hover:text-[#0B1F3A]'}`}>
                              {lvl === 'high' ? 'High' : 'Medium'}
                            </button>
                          ))}
                        </div>
                        <span className="font-mono text-[10px] text-[#64748B]">
                          {effort === 'high' ? 'DeepSeek V4 Pro · deeper reasoning · up to ~5 min' : 'DeepSeek Flash · faster · lower cost'}
                        </span>
                      </div>
                      <button type="button" disabled={selectedFiles.length === 0 || running} onClick={() => runAudit()}
                        title={files.length === 0 ? 'Upload contract files first — or try a preset below' : selectedFiles.length === 0 ? 'Tick at least one file to audit' : undefined}
                        className="w-full lg:w-auto inline-flex items-center justify-center gap-2 px-7 py-3 rounded-xl font-bold text-xs sm:text-sm bg-[#059669] hover:bg-[#047857] text-white shadow-signal transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-[#059669]">
                        {running ? <span className="spinner">⬡</span> : <Zap className="w-4 h-4" strokeWidth={2.5} />}
                        <span>{running ? 'Running audit…' : 'Run OTISEC Audit'}</span>
                      </button>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-xs text-[#475569]">
                      <span className="font-mono text-[11px] font-semibold">Try live target preset:</span>
                      {([['lending', 'Lending Protocol'], ['dex', 'Uniswap V4 Hook / DEX'], ['bridge', 'Cross-Chain Bridge']] as [Proto, string][]).map(([p, label]) => (
                        <button key={p} type="button" disabled={running} onClick={() => runAudit(p)}
                          className="font-mono text-xs font-semibold px-3 py-1.5 rounded-lg bg-[#F4F6F9] hover:bg-[#0B1F3A] text-[#0B1F3A] hover:text-white border border-[#D8E0EA] transition-all cursor-pointer disabled:opacity-50">
                          {label}
                        </button>
                      ))}
                    </div>

                    {/* Four-gate stepper */}
                    <div className="mt-7 pt-6 border-t border-[#D8E0EA]">
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                        <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#334155]">Mandatory Four-Gate Validation Pipeline</span>
                        <span className={`font-mono text-xs font-semibold ${running ? 'text-[#B45309]' : apiError ? 'text-[#BE123C]' : 'text-[#059669]'}`}>{gateStatusText}</span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        {GATES.map((g, i) => {
                          const st = gateState(i)
                          const card = st === 'PASSED' ? 'bg-[#ECFDF5] border-[#059669]'
                            : st === 'RUNNING' ? 'bg-[#FFFBEB] border-[#F59E0B]'
                              : st === 'HALTED' ? 'bg-[#FFF1F2] border-[#FECDD3]'
                                : st === 'QUEUED' ? 'bg-[#F4F6F9] border-[#D8E0EA] opacity-65'
                                  : 'bg-[#F4F6F9] border-[#059669]/40'
                          const badge = st === 'PASSED' ? 'bg-[#059669] text-white border-[#059669]'
                            : st === 'RUNNING' ? 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]'
                              : st === 'HALTED' ? 'bg-white text-[#BE123C] border-[#FECDD3]'
                                : st === 'QUEUED' ? 'bg-white text-[#475569] border-[#D8E0EA]'
                                  : 'bg-[#ECFDF5] text-[#059669] border-[#A7F3D0]'
                          return (
                            <div key={g.n} className={`p-3.5 rounded-xl border transition-all ${card}`}>
                              <div className="flex items-center justify-between font-mono text-[11px] mb-1">
                                <span className="text-[#059669] font-bold">GATE {g.n}</span>
                                <span className={`px-1.5 py-0.5 rounded border font-bold text-[10px] ${badge}`}>{st === 'PASSED' ? 'PASSED ✓' : st}</span>
                              </div>
                              <div className="font-display font-bold text-sm text-[#0B1F3A]">{g.title}</div>
                              <div className="text-[11px] text-[#475569] mt-0.5">{g.desc}</div>
                            </div>
                          )
                        })}
                      </div>
                      {running && <ProgressBar progress={progress} label={progressLabel} style={{ marginTop: 16 }} />}
                    </div>

                    {apiError && (
                      <div className="mt-6 p-4 rounded-xl bg-[#FFF1F2] border border-[#FECDD3] text-sm text-[#9F1239]">
                        <strong>Audit failed:</strong> {apiError}
                        <div className="text-xs opacity-80 mt-1">No findings were produced for this run — fix the error and run again.</div>
                      </div>
                    )}

                    {/* Lead finding panel */}
                    <div ref={findingsRef} id="results" className="scroll-mt-24">
                      {lead && (
                        <div className="mt-6 rounded-2xl bg-white border border-[#D8E0EA] shadow-sm overflow-hidden">
                          <div className="px-5 py-3.5 bg-[#0B1F3A] border-b border-[#1E3A5F] flex flex-wrap items-center justify-between gap-3">
                            <div className="flex flex-wrap items-center gap-2.5">
                              <span className={`font-mono text-xs font-bold px-2.5 py-0.5 rounded border ${
                                lead.sev === 'CRITICAL' ? 'bg-rose-500/20 text-rose-200 border-rose-400/40'
                                  : lead.sev === 'HIGH' ? 'bg-orange-500/20 text-orange-200 border-orange-400/40'
                                    : 'bg-sky-500/20 text-sky-200 border-sky-400/40'}`}>
                                {lead.sev}{typeof lead.confidence === 'number' ? ` · ${lead.confidence}% CONFIDENCE` : ''}
                              </span>
                              <span className="font-display font-bold text-sm text-white">
                                {isSample ? 'Sample output · Lending preset' : auditMeta}
                              </span>
                              {hasRun && (
                                <span className={`font-mono text-[10px] font-bold px-2 py-0.5 rounded border ${isLive ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40' : 'bg-amber-500/20 text-amber-200 border-amber-400/40'}`}>
                                  {isLive ? 'LIVE' : 'DEMO'}
                                </span>
                              )}
                            </div>
                            <div className="font-mono text-xs font-semibold text-[#34D399]">
                              {isSample ? 'Upload contracts to generate live findings' : `✓ Gate-validated${leadPoc ? ' · PoC included' : ''}`}
                            </div>
                          </div>
                          <div className="p-5 space-y-4">
                            <div>
                              <h3 className="font-display font-bold text-lg text-[#0B1F3A] mb-1">{lead.title}</h3>
                              <Markdown content={lead.summary} />
                            </div>
                            {leadPoc && (
                              <div className="rounded-xl bg-[#0A1628] border border-[#1E293B] overflow-hidden shadow-md">
                                <div className="px-4 py-2.5 bg-[#0F213C] border-b border-white/10 flex items-center justify-between gap-3">
                                  <span className="font-mono text-[11px] font-semibold text-[#34D399] truncate">forge test --match-test {lead.id ? lead.id.replace(/[^A-Za-z0-9_]/g, '_') : 'testExploit'} -vvv</span>
                                  <button type="button" onClick={copyPoc} className="shrink-0 inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold px-2.5 py-1 rounded bg-white/10 hover:bg-[#10B981] text-white hover:text-[#0A1628] transition-colors cursor-pointer">
                                    <Copy className="w-3 h-3" /> Copy Foundry PoC
                                  </button>
                                </div>
                                <pre className="p-4 font-mono text-xs text-slate-100 overflow-x-auto leading-relaxed max-h-96">{leadPoc}</pre>
                              </div>
                            )}
                            <div className="p-4 rounded-xl bg-[#FFFBEB] border border-[#F59E0B]/50 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                              <div>
                                <div className="font-display font-bold text-sm text-[#0B1F3A]">Need full line-by-line manual review &amp; formal Certora verification?</div>
                                <div className="text-xs text-[#334155] mt-0.5">Upgrade this automated scan into a signed institutional audit report with remediation review.</div>
                              </div>
                              <button type="button" onClick={() => openQuoteDrawer('Manual Verification & Formal PoC')}
                                className="shrink-0 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl font-bold text-xs bg-[#B45309] hover:bg-[#92400E] text-white shadow-bullion transition-all cursor-pointer">
                                <span>Request Manual Verification &amp; Formal PoC</span><span>→</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      )}

                      {hasRun && !running && !apiError && findings.length === 0 && (
                        <div className="mt-6 p-5 rounded-2xl bg-[#ECFDF5] border border-[#A7F3D0] text-sm text-[#065F46]">
                          <strong>No findings survived the four gates.</strong> The engine found nothing exploitable in scope — consider a manual retainer for full assurance.
                        </div>
                      )}

                      {/* Full report */}
                      {hasRun && findings.length > 0 && (
                        <div className="mt-8">
                          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                            <h3 className="font-display font-bold text-lg text-[#0B1F3A]">Full Findings Report</h3>
                            {isLive && <ExportButtons payload={{ filename: auditedNames || 'audit', findings, leads, soloditRefs, corpus }} />}
                          </div>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
                            {([['Critical', sevCounts.CRITICAL || 0, 'text-[#BE123C]'], ['High', sevCounts.HIGH || 0, 'text-[#B45309]'], ['Medium', sevCounts.MEDIUM || 0, 'text-[#A16207]'], ['Low / Info', (sevCounts.LOW || 0) + (sevCounts.INFO || 0), 'text-[#1D4ED8]']] as [string, number, string][]).map(([l, v, c]) => (
                              <div key={l} className="rounded-xl bg-[#F4F6F9] border border-[#D8E0EA] px-4 py-3">
                                <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#475569]">{l}</div>
                                <div className={`font-mono text-2xl font-bold ${c}`}>{v}</div>
                              </div>
                            ))}
                          </div>
                          {findings.map((f, i) => (
                            <FindingCard key={`${f.id}-${i}`} finding={f} index={i} isLive={isLive} />
                          ))}
                        </div>
                      )}

                      {leads.length > 0 && (
                        <div className="mt-6">
                          <div className="flex items-center gap-2 mb-3">
                            <AlertTriangle className="w-4 h-4 text-[#B45309]" />
                            <h3 className="text-sm font-semibold text-[#0B1F3A]">Leads for manual review</h3>
                            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded-full bg-[#EAEFF5] text-[#475569]">{leads.length}</span>
                          </div>
                          <div className="space-y-2">
                            {leads.map((l, i) => (
                              <div key={i} className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3">
                                <div className="text-xs font-semibold text-[#92400E] mb-1">{l.title}</div>
                                <div className="font-mono text-[10px] text-[#B45309] mb-1.5">{l.codeSmells}</div>
                                <div className="text-xs text-[#334155] leading-relaxed">{l.description}</div>
                                {l.vector && <div className="mt-1.5 inline-block font-mono text-[10px] px-1.5 py-0.5 rounded bg-white border border-[#FDE68A] text-[#92400E]" title={l.vector}>vector: {vectorLabel(l.vector)}</div>}
                                {Array.isArray(l.precedents) && l.precedents.length > 0 && <div className="mt-2"><CorpusPrecedents refs={l.precedents} /></div>}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {hasRun && isLive && <AttackVectorProfile corpus={corpus} />}

                      {soloditRefs.length > 0 && (
                        <div className="mt-6">
                          <div className="flex items-center gap-2 mb-3">
                            <ExternalLink className="w-3.5 h-3.5 text-[#059669]" />
                            <h3 className="text-sm font-semibold text-[#0B1F3A]">Real-world precedent (Solodit)</h3>
                            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded-full bg-[#EAEFF5] text-[#475569]">{soloditRefs.length}</span>
                          </div>
                          <div className="space-y-2">
                            {soloditRefs.map((r, i) => (
                              <a key={i} href={r.sourceLink} target="_blank" rel="noreferrer" className="block rounded-xl border border-[#D8E0EA] bg-white p-3 hover:border-[#0B1F3A] transition-colors">
                                <div className="flex items-center gap-2 mb-1">
                                  <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#F4F6F9] text-[#475569] uppercase">{r.severity}</span>
                                  <span className="text-xs font-semibold text-[#0B1F3A] flex-1">{r.title}</span>
                                  <ExternalLink className="w-3 h-3 text-[#94A3B8]" />
                                </div>
                                <div className="text-[11px] text-[#64748B]">{r.firm} audit of {r.protocol}{r.tags.length > 0 ? ` · ${r.tags.join(', ')}` : ''}</div>
                              </a>
                            ))}
                          </div>
                        </div>
                      )}

                      {detectedProtocol && hasRun && (
                        <div className="mt-4 font-mono text-[11px] text-[#475569]">Detected protocol: <span className="font-bold text-[#0B1F3A]">{detectedProtocol}</span></div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* ── TAB: PROBABILITY MODELS ── */}
              {tab === 'prob' && (
                <div className="p-6 sm:p-8">
                  <PanelHeader title="17 Quantitative Exploit Probability Models" sub="Mathematical exploit likelihood scoring across Markov, Bayesian, Kalman, and HMM engines — each mapped into the risk score."
                    pill={`${filteredModels.length}/17 MODELS`} />
                  <input type="text" value={modelSearch} onChange={e => setModelSearch(e.target.value)} placeholder="Search models, applications, risk scenarios…"
                    className="w-full mb-5 px-3.5 py-2 rounded-xl bg-[#F4F6F9] border border-[#D8E0EA] text-xs font-mono text-[#0B1F3A] placeholder-[#64748B] focus:outline-none focus:border-[#0B1F3A]" />
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {filteredModels.map((m, i) => (
                      <button key={m.id} type="button" onClick={() => setOpenModels(p => ({ ...p, [m.id]: !p[m.id] }))}
                        className={`text-left p-4 rounded-xl bg-[#F4F6F9] border transition-all ${openModels[m.id] ? 'border-[#0B1F3A]' : 'border-[#D8E0EA] hover:border-[#0B1F3A]'}`}>
                        <div className={`font-mono text-[11px] font-bold mb-1 ${i % 2 ? 'text-[#059669]' : 'text-[#B45309]'}`}>{String(i + 1).padStart(2, '0')} · {m.name.toUpperCase()}</div>
                        <div className="text-xs text-[#475569] mb-2">{m.desc}</div>
                        <div className="font-mono text-[10px] bg-white border border-[#D8E0EA] rounded px-2 py-1 text-[#334155] overflow-x-auto">{m.formula}</div>
                        {openModels[m.id] && (
                          <div className="mt-3 space-y-2.5">
                            <div>
                              <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#059669] mb-1">Applications</div>
                              {m.apps.map((a, j) => <div key={j} className="text-[11px] text-[#334155] leading-relaxed">· {a}</div>)}
                            </div>
                            <div className="rounded-lg bg-[#FFFBEB] border border-[#FDE68A] p-2.5">
                              <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#B45309] mb-1">Risk Scenarios</div>
                              {m.risks.map((r, j) => <div key={j} className="text-[11px] text-[#92400E] leading-relaxed">· {r}</div>)}
                            </div>
                            {m.aave && (
                              <div className="rounded-lg bg-[#F5F3FF] border border-[#DDD6FE] p-2.5">
                                <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#6D28D9] mb-1">Aave V3</div>
                                <div className="text-[11px] text-[#5B21B6] leading-relaxed">{m.aave}</div>
                              </div>
                            )}
                          </div>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* ── TAB: AAVE CHECKLIST ── */}
              {tab === 'aave' && (
                <div className="p-6 sm:p-8">
                  <PanelHeader title={`Aave V2 + V3 Interactive Security Checklist (${totalAaveItems} Items)`} sub="Toggle items to verify lending protocol compliance across E-Mode, isolation caps, and oracle sentinels."
                    pill={`${checkedCount}/${totalAaveItems} VERIFIED`} pillTone="bullion" />
                  <div className="flex flex-wrap gap-2 mb-5">
                    <button type="button" onClick={() => {
                      const all: Record<string, boolean> = {}
                      AAVE_CHECKLIST.forEach((s, si) => s.items.forEach((_, ii) => { all[`${si}-${ii}`] = true }))
                      setCheckedItems(all)
                    }} className="font-mono text-[11px] font-semibold px-3 py-1.5 rounded-lg bg-[#ECFDF5] text-[#059669] border border-[#A7F3D0]">Check all</button>
                    <button type="button" onClick={() => setCheckedItems({})} className="font-mono text-[11px] font-semibold px-3 py-1.5 rounded-lg bg-[#FFF1F2] text-[#BE123C] border border-[#FECDD3]">Reset</button>
                    <a href="https://docs.aave.com/risk/" target="_blank" rel="noreferrer" className="font-mono text-[11px] font-semibold px-3 py-1.5 rounded-lg bg-[#F4F6F9] text-[#0B1F3A] border border-[#D8E0EA] inline-flex items-center gap-1">Risk Framework <ExternalLink className="w-3 h-3" /></a>
                    <a href="https://github.com/aave/aave-v3-core" target="_blank" rel="noreferrer" className="font-mono text-[11px] font-semibold px-3 py-1.5 rounded-lg bg-[#F4F6F9] text-[#0B1F3A] border border-[#D8E0EA] inline-flex items-center gap-1">V3 Source <ExternalLink className="w-3 h-3" /></a>
                  </div>
                  <div className="space-y-4">
                    {AAVE_CHECKLIST.map((sec, si) => (
                      <div key={si} className="rounded-xl border border-[#D8E0EA] overflow-hidden">
                        <button type="button" onClick={() => setOpenAaveSecs(p => ({ ...p, [si]: !p[si] }))}
                          className="w-full flex items-center justify-between px-4 py-3 bg-[#F4F6F9] hover:bg-[#EAEFF5] transition-colors">
                          <span className="font-mono text-xs font-bold text-[#0B1F3A] text-left">{sec.section}</span>
                          <span className="flex items-center gap-2 font-mono text-[10px] text-[#64748B]">
                            {sec.items.filter((_, ii) => checkedItems[`${si}-${ii}`]).length}/{sec.items.length}
                            {openAaveSecs[si] ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                          </span>
                        </button>
                        {!openAaveSecs[si] && (
                          <div className="p-3 grid grid-cols-1 md:grid-cols-2 gap-2">
                            {sec.items.map((item, ii) => {
                              const k = `${si}-${ii}`
                              return (
                                <label key={ii} className="p-3 rounded-lg bg-white border border-[#D8E0EA] flex items-start gap-3 cursor-pointer hover:border-[#0B1F3A]">
                                  <input type="checkbox" checked={!!checkedItems[k]} onChange={() => setCheckedItems(p => ({ ...p, [k]: !p[k] }))} className="accent-[#059669] w-4 h-4 mt-0.5 shrink-0" />
                                  <span>
                                    <span className="block text-xs font-semibold text-[#0B1F3A] leading-relaxed">{item.t}</span>
                                    <span className="block text-[11px] text-[#64748B] mt-0.5">Why: {item.w}</span>
                                  </span>
                                </label>
                              )
                            })}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* ── TAB: VULN MATRIX ── */}
              {tab === 'matrix' && (
                <div className="p-6 sm:p-8">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
                    <div>
                      <h3 className="font-display font-bold text-lg text-[#0B1F3A]">{VULN_MATRIX.length}-Class Vulnerability Matrix</h3>
                      <p className="text-xs sm:text-sm text-[#475569]">Cross-referenced against SmartBugs, SWC, DASP, Immunefi bounty precedent and live Solodit corroboration.</p>
                    </div>
                    <input type="text" value={matrixQuery} onChange={e => setMatrixQuery(e.target.value)} placeholder="Filter by class, SWC, or model…"
                      className="px-3.5 py-2 rounded-xl bg-[#F4F6F9] border border-[#D8E0EA] text-xs font-mono text-[#0B1F3A] placeholder-[#64748B] focus:outline-none focus:border-[#0B1F3A]" />
                  </div>
                  <div className="flex flex-wrap gap-2 mb-4">
                    {(['all', 'High', 'Medium', 'Low'] as const).map(f => (
                      <button key={f} type="button" onClick={() => setMatrixFilter(f)}
                        className={`font-mono text-[11px] font-semibold px-3 py-1.5 rounded-lg border capitalize transition-all ${matrixFilter === f ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]' : 'bg-[#F4F6F9] text-[#334155] border-[#D8E0EA] hover:border-[#0B1F3A]'}`}>
                        {f}
                      </button>
                    ))}
                    <span className="ml-auto self-center font-mono text-[11px] text-[#64748B]">{queriedMatrix.length} shown</span>
                  </div>
                  <div className="overflow-x-auto rounded-xl border border-[#D8E0EA]">
                    <table className="w-full min-w-[760px] text-left border-collapse font-mono text-xs">
                      <thead>
                        <tr className="border-b border-[#D8E0EA] bg-[#F4F6F9] text-[#334155]">
                          {['Vulnerability Class', 'Severity', 'SWC / DASP', 'Prob Model', 'Aave Surface', 'Detection', 'Real-World Precedent'].map(h => (
                            <th key={h} className="py-2.5 px-3 font-bold">{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#D8E0EA] text-[#0B1F3A]">
                        {queriedMatrix.map((v, i) => (
                          <tr key={i} className="hover:bg-[#F8FAFC]">
                            <td className="py-2.5 px-3 font-semibold">{v.n}</td>
                            <td className="py-2.5 px-3">
                              <span className={`px-2 py-0.5 rounded border text-[10px] font-bold ${v.s === 'High' ? 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]' : v.s === 'Medium' ? 'bg-[#FEFCE8] text-[#A16207] border-[#FEF08A]' : 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]'}`}>{v.s}</span>
                            </td>
                            <td className="py-2.5 px-3 text-[#475569]">
                              {v.swc && v.swc !== '-' ? <a href={`https://swcregistry.io/docs/${v.swc}`} target="_blank" rel="noreferrer" className="underline text-[#1D4ED8]">{v.swc}</a> : '—'}
                              {v.dasp && v.dasp !== '-' && <span className="ml-1">{v.dasp}</span>}
                            </td>
                            <td className="py-2.5 px-3 font-semibold text-[#059669]">{v.prob}</td>
                            <td className="py-2.5 px-3 text-[#475569] font-sans">{v.aave}</td>
                            <td className="py-2.5 px-3 text-[#64748B]">{v.det}</td>
                            <td className="py-2.5 px-3 text-[#334155] font-sans min-w-[220px]">
                              {v.precedent && <div className="mb-1">{v.precedent}</div>}
                              {v.solodit && <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0]">Live Solodit corroboration</span>}
                              {!v.precedent && !v.solodit && '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* ── TAB: CHAINLIGHT 2024 ── */}
              {tab === 'insights' && (
                <div className="p-6 sm:p-8">
                  <h3 className="font-display font-bold text-lg text-[#0B1F3A] mb-1">ChainLight 2024 Exploit Postmortem Intelligence ($2.1B)</h3>
                  <p className="text-xs sm:text-sm text-[#475569] mb-5">Empirical exploit loss data calibrating OTISEC's adversarial detection weights.</p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
                    {[
                      { v: '67%', t: 'Business-Logic Flaws', d: 'Invariant breaks, rounding asymmetries, and broken state machines missed by linters.', c: 'text-[#B45309]' },
                      { v: '41%', t: 'Flash-Loan Amplified', d: 'Single-block liquidity skews and unsettled callback reentrancy.', c: 'text-[#059669]' },
                      { v: '$2.1B', t: '2024 Total Value Exploited', d: 'Access control, oracle manipulation, reentrancy, and bridge failures.', c: 'text-[#0B1F3A]' },
                    ].map(s => (
                      <div key={s.t} className="p-5 rounded-xl bg-[#F4F6F9] border border-[#D8E0EA]">
                        <div className={`font-mono text-2xl font-bold ${s.c}`}>{s.v}</div>
                        <div className="font-display font-bold text-sm text-[#0B1F3A] mt-1">{s.t}</div>
                        <p className="text-xs text-[#475569] mt-1">{s.d}</p>
                      </div>
                    ))}
                  </div>
                  <div className="space-y-3">
                    {CHAINLIGHT_INSIGHTS.map((ins, i) => (
                      <div key={i} className="rounded-xl border border-[#D8E0EA] bg-white p-4">
                        <div className="flex items-center gap-3 mb-2">
                          <span className="text-lg">{ins.icon}</span>
                          <span className="font-display font-bold text-sm text-[#0B1F3A] flex-1">{ins.title}</span>
                          <span className="font-mono text-[10px] text-[#64748B]">{ins.year}</span>
                        </div>
                        <p className="text-xs text-[#334155] leading-relaxed mb-2">{ins.body}</p>
                        <div className="flex flex-wrap gap-1.5">
                          {ins.tags.map(t => <span key={t} className="font-mono text-[10px] px-2 py-0.5 rounded bg-[#F4F6F9] text-[#475569] border border-[#D8E0EA]">{t}</span>)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* ── TAB: BAYESIAN RISK SCORE ── */}
              {tab === 'score' && (
                <div className="p-6 sm:p-8">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
                    <div>
                      <h3 className="font-display font-bold text-lg text-[#0B1F3A]">8-Dimension Bayesian Risk Score</h3>
                      <p className="text-xs sm:text-sm text-[#475569]">
                        {isLive && findings.length > 0 ? 'Recomputed from this audit’s findings — all 17 probability models weighted across 8 dimensions.' : 'Demo baseline — run a live audit to recompute every dimension from real findings.'}
                      </p>
                    </div>
                    <div className="px-4 py-2 rounded-xl bg-[#F4F6F9] border border-[#D8E0EA] font-mono text-sm font-semibold text-[#0B1F3A] whitespace-nowrap">
                      Composite Score: <span className={`font-bold ${overall > 75 ? 'text-[#059669]' : overall > 50 ? 'text-[#B45309]' : 'text-[#BE123C]'}`}>{overall} / 100</span>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 font-mono text-xs">
                    {scoreDims.map(d => {
                      const tone = d.v > 75 ? ['text-[#059669]', 'bg-[#059669]'] : d.v > 50 ? ['text-[#B45309]', 'bg-[#D97706]'] : ['text-[#BE123C]', 'bg-[#E11D48]']
                      return (
                        <div key={d.l} className="p-3.5 rounded-xl bg-[#F4F6F9] border border-[#D8E0EA]">
                          <div className="flex justify-between mb-2"><span className="text-[#334155] font-semibold">{d.l}</span><span className={`font-bold ${tone[0]}`}>{d.v}</span></div>
                          <div className="h-1.5 rounded-full bg-[#EAEFF5] overflow-hidden"><div className={`h-full rounded-full transition-all duration-700 ${tone[1]}`} style={{ width: `${d.v}%` }} /></div>
                          <div className="mt-2 text-[10px] text-[#64748B] truncate" title={d.models.join(' · ')}>{d.models.join(' · ')}</div>
                        </div>
                      )
                    })}
                  </div>
                  <div className="mt-5 p-3.5 rounded-xl bg-[#EFF6FF] border border-[#BFDBFE] text-xs text-[#1E3A8A] leading-relaxed">
                    <strong>Bayesian update rule:</strong> P(vuln|evidence) = P(evidence|vuln)·P(vuln) / P(evidence). Each finding’s severity and confidence deduct from every dimension whose mapped model appears in its “prob” tags; untouched dimensions stay at baseline.
                  </div>
                </div>
              )}

              {/* ── TAB: HISTORY ── */}
              {tab === 'history' && (
                <div className="p-6 sm:p-8">
                  <PastReportsList />
                </div>
              )}
            </div>
          </div>
        </section>

        {/* ══ FEATURED REPORTS ══ */}
        <section id="reports" className="relative scroll-mt-20 py-16 sm:py-24 px-4 sm:px-6 lg:px-8 border-b border-[#D8E0EA] bg-white">
          <div className="max-w-6xl mx-auto">
            <div className="mb-14">
              <div className="text-center font-mono text-[11px] font-bold uppercase tracking-widest text-[#475569] mb-5">Institutional Protocol Architectures &amp; Invariant Benchmarks Covered</div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                {PROTOCOL_STRIP.map((p, i) => (
                  <div key={p} className="px-4 py-3 rounded-xl bg-[#F4F6F9] border border-[#D8E0EA] flex items-center justify-center gap-2 font-display font-bold text-sm text-[#0B1F3A]">
                    <span className={`w-2 h-2 rounded-full ${i % 2 ? 'bg-[#B45309]' : 'bg-[#059669]'}`} /><span>{p}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-10">
              <div>
                <div className="font-mono text-xs font-bold uppercase tracking-widest text-[#B45309] mb-2">Institutional Audit Archive</div>
                <h2 className="font-display font-semibold text-3xl sm:text-4xl text-[#0B1F3A] tracking-tight"><AnimatedText>Featured Gate-Validated Audit Reports</AnimatedText></h2>
              </div>
              <p className="text-sm text-[#475569] max-w-md">Real business-logic vulnerabilities isolated and proven with executable Foundry PoCs prior to institutional capital deployment.</p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {FEATURED_REPORTS.map(r => (
                <div key={r.key} className="institutional-card rounded-2xl p-6 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-4">
                      <SevPill sev={r.sev} />
                      <span className="font-mono text-[11px] font-semibold px-2.5 py-0.5 rounded bg-[#F4F6F9] text-[#334155] border border-[#D8E0EA] text-right">{r.category}</span>
                    </div>
                    <h3 className="font-display font-bold text-lg text-[#0B1F3A] mb-2">{r.title}</h3>
                    <div className="text-sm text-[#475569] leading-relaxed mb-5 [&_p]:!text-sm [&_p]:!text-[color:var(--ws-muted)]"><Markdown content={r.teaser} /></div>
                  </div>
                  <div className="pt-4 border-t border-[#D8E0EA] flex items-center justify-between gap-3">
                    <span className="font-mono text-xs font-bold text-[#059669]">{r.footer}</span>
                    <button type="button" onClick={() => setReportKey(r.key)} className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-bold text-xs bg-[#0B1F3A] hover:bg-[#14325B] text-white transition-all cursor-pointer">
                      <span>Inspect Summary</span><span>↗</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ══ CAPABILITIES ══ */}
        <section id="capabilities" className="relative scroll-mt-20 py-16 sm:py-24 px-4 sm:px-6 lg:px-8 border-b border-[#D8E0EA] bg-[#F4F6F9]">
          <div className="max-w-6xl mx-auto">
            <div className="text-center max-w-2xl mx-auto mb-14">
              <div className="font-mono text-xs font-bold uppercase tracking-widest text-[#059669] mb-2">Adversarial Detection Suite</div>
              <h2 className="font-display font-semibold text-3xl sm:text-4xl text-[#0B1F3A] tracking-tight mb-3"><AnimatedText>Core Security Capabilities</AnimatedText></h2>
              <p className="text-sm sm:text-base text-[#475569]">Six specialized static, symbolic, and probabilistic analyzers built to catch complex DeFi business-logic exploits.</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {CAPABILITIES.map(c => {
                const Ico = CAP_ICONS[c.icon]
                const tile = 'rose' in c ? 'bg-[#FFF1F2] border border-[#FECDD3] text-[#BE123C]' : c.dark ? 'bg-[#0B1F3A] text-[#FBBF24]' : 'bg-[#ECFDF5] border border-[#A7F3D0] text-[#059669]'
                return (
                  <div key={c.title} className="institutional-card rounded-2xl p-6">
                    <div className="flex items-center justify-between gap-3 mb-5">
                      <div className={`w-11 h-11 rounded-xl flex items-center justify-center ${tile}`}><Ico className="w-5 h-5" /></div>
                      <span className={`font-mono text-[10px] font-bold tracking-wider uppercase px-2.5 py-1 rounded-md border ${'rose' in c ? 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]' : 'bg-[#F4F6F9] text-[#334155] border-[#D8E0EA]'}`}>{c.tag}</span>
                    </div>
                    <h3 className="font-display font-bold text-lg text-[#0B1F3A] mb-2">{c.title}</h3>
                    <p className="text-sm text-[#475569] leading-relaxed">{c.desc}</p>
                  </div>
                )
              })}
            </div>
          </div>
        </section>

        {/* ══ ENGAGEMENT TIERS ══ */}
        <section id="engagement-tiers" className="relative scroll-mt-20 py-16 sm:py-24 px-4 sm:px-6 lg:px-8 bg-white">
          <div className="max-w-6xl mx-auto">
            <div className="text-center max-w-2xl mx-auto mb-14">
              <div className="font-mono text-xs font-bold uppercase tracking-widest text-[#B45309] mb-2">Engagement Models</div>
              <h2 className="font-display font-semibold text-3xl sm:text-4xl text-[#0B1F3A] tracking-tight mb-3"><AnimatedText>Automated Pre-Audit Triage or Full Manual Retainer</AnimatedText></h2>
              <p className="text-sm sm:text-base text-[#475569]">Start with instant V2.2 invariant scanning during development, then lock in a dedicated senior security team before institutional capital deployment.</p>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-stretch">
              <div className="rounded-2xl bg-[#F4F6F9] border border-[#D8E0EA] p-7 sm:p-8 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-4">
                    <span className="font-mono text-xs font-bold px-3 py-1 rounded-full bg-[#ECFDF5] text-[#059669] border border-[#A7F3D0]">SELF-SERVE ENGINE V2.2</span>
                  </div>
                  <h3 className="font-display font-bold text-2xl text-[#0B1F3A] mb-2">Automated Sentinel Scan</h3>
                  <p className="text-sm text-[#475569] mb-6">Continuous CI/CD invariant sweeps and instant pre-audit vulnerability discovery across Solidity, Move, Vyper, and Rust.</p>
                  <ul className="space-y-3.5 text-sm text-[#334155] mb-8">
                    {SELF_SERVE_FEATURES.map(f => (
                      <li key={f} className="flex items-start gap-3"><Check className="w-5 h-5 text-[#059669] shrink-0 mt-0.5" strokeWidth={2.5} /><span>{f}</span></li>
                    ))}
                  </ul>
                </div>
                <a href="#workbench" onClick={() => setTab('audit')} className="w-full inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl font-bold text-sm bg-white hover:bg-[#0B1F3A] text-[#0B1F3A] hover:text-white border border-[#0B1F3A] transition-all">
                  <span>Launch Automated Scanner</span><span>↑</span>
                </a>
              </div>

              <div className="rounded-2xl bg-[#0B1F3A] border-2 border-[#0B1F3A] shadow-workbench p-7 sm:p-8 flex flex-col justify-between relative text-white">
                <div className="absolute -top-3.5 right-6 font-mono text-[11px] font-bold uppercase tracking-wider px-3.5 py-1 rounded-full bg-[#B45309] text-white border border-[#FBBF24]/50 shadow-md">Institutional Authority</div>
                <div>
                  <div className="flex items-center justify-between gap-2 mb-4">
                    <span className="font-mono text-xs font-bold px-3 py-1 rounded-full bg-white/10 text-[#FDE68A] border border-white/20">PRIVATE BANKING-GRADE RETAINER</span>
                    <span className="font-mono text-xs text-[#34D399] font-semibold">Mainnet Ready</span>
                  </div>
                  <h3 className="font-display font-bold text-2xl text-white mb-2">Full Manual Audit Retainer</h3>
                  <p className="text-sm text-[#CBD5E1] mb-6">End-to-end adversarial security engagement led by senior smart contract auditors for high-TVL DeFi protocols, L2s, and institutional bridges.</p>
                  <ul className="space-y-3.5 text-sm text-white mb-8">
                    {RETAINER_FEATURES.map(f => (
                      <li key={f.strong} className="flex items-start gap-3"><Check className="w-5 h-5 text-[#FBBF24] shrink-0 mt-0.5" strokeWidth={2.5} /><span><strong className="text-[#FDE68A]">{f.strong}</strong> {f.rest}</span></li>
                    ))}
                  </ul>
                </div>
                <button type="button" onClick={() => openQuoteDrawer('Full Manual Audit Retainer')} className="w-full inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl font-bold text-sm bg-[#B45309] hover:bg-[#92400E] text-white border border-[#FBBF24]/40 shadow-bullion transition-all cursor-pointer">
                  <span>Request Full Audit Quote</span><span>→</span>
                </button>
              </div>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />

      {/* Featured report modal */}
      {report && (
        <div className="fixed inset-0 z-50 bg-[#0B1F3A]/65 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setReportKey(null)}>
          <div role="dialog" aria-modal="true" aria-label={report.title} className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white border border-[#D8E0EA] p-6 sm:p-7 shadow-2xl space-y-4" onClick={e => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-4 border-b border-[#D8E0EA] pb-4">
              <div>
                <SevPill sev={report.sev} label={report.badge} />
                <h3 className="font-display font-bold text-xl text-[#0B1F3A] mt-2">{report.title}</h3>
              </div>
              <button type="button" onClick={() => setReportKey(null)} className="p-2 rounded-xl bg-[#F4F6F9] text-[#475569] hover:text-[#0B1F3A] cursor-pointer" aria-label="Close"><X className="w-4 h-4" /></button>
            </div>
            <p className="text-sm text-[#334155] leading-relaxed">{report.body}</p>
            <div className="rounded-xl bg-[#0A1628] border border-[#1E293B] p-4 font-mono text-xs text-[#34D399] overflow-x-auto"><pre>{report.poc}</pre></div>
            <div className="pt-3 flex flex-wrap items-center justify-between gap-3">
              <span className="font-mono text-xs font-semibold text-[#475569]">Verified via 4-Gate Validation + Manual Remediation Review</span>
              <button type="button" onClick={() => { setReportKey(null); openQuoteDrawer('Audit Inquiry from Past Report') }} className="px-4 py-2.5 rounded-xl font-bold text-xs bg-[#B45309] hover:bg-[#92400E] text-white shadow-bullion cursor-pointer">
                Book Similar Protocol Audit →
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

const CAP_ICONS = { scale: Scale, zap: Zap, anchor: Anchor, chart: BarChart3, clipboard: ClipboardCheck, search: Search } as const

function SevPill({ sev, label }: { sev: 'CRITICAL' | 'HIGH' | 'MEDIUM'; label?: string }) {
  const cls = sev === 'CRITICAL' ? 'bg-[#FFF1F2] text-[#BE123C] border-[#FECDD3]' : sev === 'HIGH' ? 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]' : 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]'
  return <span className={`inline-block font-mono text-[11px] font-bold px-2.5 py-0.5 rounded border ${cls}`}>{label || sev}</span>
}

function PanelHeader({ title, sub, pill, pillTone = 'signal' }: { title: string; sub: string; pill: string; pillTone?: 'signal' | 'bullion' }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
      <div>
        <h3 className="font-display font-bold text-lg text-[#0B1F3A]">{title}</h3>
        <p className="text-xs sm:text-sm text-[#475569]">{sub}</p>
      </div>
      <span className={`font-mono text-xs font-bold px-3 py-1 rounded-lg border ${pillTone === 'bullion' ? 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]' : 'bg-[#ECFDF5] text-[#059669] border-[#A7F3D0]'}`}>{pill}</span>
    </div>
  )
}
