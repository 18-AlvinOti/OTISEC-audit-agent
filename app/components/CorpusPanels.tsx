import { ExternalLink, Library } from 'lucide-react'
import type { CorpusRef, CorpusSummary } from '@/lib/data'

const SEV_TONE: Record<string, string> = {
  critical: 'bg-[#FFF1F2] text-[#BE123C] border-[#FECDD3]',
  high: 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]',
  medium: 'bg-[#FEFCE8] text-[#A16207] border-[#FEF08A]',
}

/** "logic_accounting.balance_shares" → "Logic accounting · balance shares" */
export function vectorLabel(vulnClass: string) {
  const [group, leaf] = vulnClass.split('.')
  const g = (group || vulnClass).replace(/_/g, ' ')
  return g.charAt(0).toUpperCase() + g.slice(1) + (leaf ? ` · ${leaf.replace(/_/g, ' ')}` : '')
}

/** Compact list of past audit findings with the same root cause (Web3 Audit Corpus). */
export function CorpusPrecedents({ refs, label = 'Historical precedent' }: { refs?: CorpusRef[]; label?: string }) {
  if (!Array.isArray(refs) || refs.length === 0) return null
  return (
    <div>
      <div className="font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-[#64748B] mb-1.5">{label}</div>
      <ul className="space-y-1">
        {refs.map((r) => (
          <li key={r.url + r.title}>
            <a href={r.url} target="_blank" rel="noreferrer" className="group flex items-start gap-2 text-[11px] leading-snug text-[#334155] hover:text-[#0B1F3A]">
              <span className={`shrink-0 mt-px font-mono text-[9px] font-bold uppercase px-1.5 py-px rounded border ${SEV_TONE[r.severity] || SEV_TONE.medium}`}>{r.severity}</span>
              <span className="min-w-0">
                <span className="font-semibold group-hover:underline">{r.title}</span>
                <span className="text-[#64748B]"> — {r.firm}, {r.project}{r.year ? ` (${r.year})` : ''}</span>
              </span>
              <ExternalLink className="w-3 h-3 shrink-0 mt-0.5 text-[#94A3B8]" />
            </a>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Attack-vector profile: classes that dominate past findings in code similar to the upload. */
export function AttackVectorProfile({ corpus }: { corpus: CorpusSummary | null }) {
  if (!corpus) return null
  if (corpus.indexed === 0) {
    return (
      <div className="mt-6 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3 text-xs text-[#92400E]">
        The findings corpus index is missing from this deploy, so this audit ran without historical attack-vector matching.
      </div>
    )
  }
  if (corpus.vectors.length === 0) return null
  const max = Math.max(...corpus.vectors.map((v) => v.share))
  return (
    <div className="mt-6">
      <div className="flex flex-wrap items-center gap-2 mb-1">
        <Library className="w-4 h-4 text-[#0B1F3A]" />
        <h3 className="text-sm font-semibold text-[#0B1F3A]">Attack-vector profile</h3>
        <span className="font-mono text-[10px] px-1.5 py-0.5 rounded-full bg-[#EAEFF5] text-[#475569]">{corpus.indexed.toLocaleString('en-US')} past findings</span>
      </div>
      <p className="text-[11px] text-[#64748B] mb-3">
        Vulnerability classes most often found in past audits of code similar to yours. The agent hunted each one; any it could not rule out appear as findings or leads.
        Source: <a className="underline hover:text-[#0B1F3A]" href="https://github.com/DicksonWu654/web3-audit-findings" target="_blank" rel="noreferrer">Web3 Audit Corpus</a> (Dickson Wu, CC BY 4.0 metadata; finding text © each audit firm).
      </p>
      <div className="space-y-2">
        {corpus.vectors.map((v) => (
          <details key={v.vulnClass} className="group rounded-xl border border-[#D8E0EA] bg-white px-3 py-2">
            <summary className="flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-1 cursor-pointer list-none">
              <span className="text-xs font-semibold text-[#0B1F3A] w-full sm:w-56 shrink-0 sm:truncate" title={v.vulnClass}>{v.label || vectorLabel(v.vulnClass)}</span>
              <span className="flex-1 h-1.5 rounded-full bg-[#EAEFF5] overflow-hidden min-w-[40px]">
                <span className="block h-full rounded-full bg-[var(--data-cyan)]" style={{ width: `${Math.max(4, (v.share / max) * 100)}%` }} />
              </span>
              <span className="font-mono text-[10px] text-[#475569] w-12 text-right shrink-0">{v.share}%</span>
              <span className="hidden sm:inline font-mono text-[10px] text-[#64748B] w-32 text-right shrink-0">
                {v.critical > 0 && <span className="text-[#BE123C]">{v.critical}C </span>}
                {v.high > 0 && <span className="text-[#B45309]">{v.high}H </span>}
                {v.medium > 0 && <span className="text-[#A16207]">{v.medium}M</span>}
              </span>
            </summary>
            <div className="pt-2">
              <CorpusPrecedents refs={v.examples} label="Examples from past audits" />
            </div>
          </details>
        ))}
      </div>
    </div>
  )
}
