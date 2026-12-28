import { useEffect, useRef, useState } from 'react'
import { Form, Link, useLocation } from 'react-router'
import { ChevronDown, Lock, LogOut, Menu, ShieldCheck, X } from 'lucide-react'
import { AppearanceList, ThemeToggle } from '@/components/ThemeTransition'
import { ENGAGEMENT_EMAIL, onOpenQuote, openQuoteDrawer } from '@/lib/quote'

/** Site pages — shared by the header popover, mobile menu and footer. */
export const SITE_LINKS = [
  { label: 'Overview', href: '/welcome' },
  { label: 'How It Works', href: '/welcome#how-it-works' },
  { label: 'Live Workbench', href: '/#workbench' },
  { label: 'Past Reports', href: '/reports' },
  { label: 'About Us', href: '/about' },
]

/** Workbench page sections (anchors on `/`). */
const SECTION_LINKS = [
  { label: 'Live Workbench', hash: 'workbench' },
  { label: 'Audit Reports', hash: 'reports' },
  { label: 'Capabilities', hash: 'capabilities' },
  { label: 'Engagement Tiers', hash: 'engagement-tiers' },
]

const REGISTRIES = [
  { label: 'Aave V3 Docs', href: 'https://docs.aave.com/developers/getting-started/readme' },
  { label: 'SWC Registry', href: 'https://swcregistry.io/' },
  { label: 'SmartBugs Benchmark', href: 'https://github.com/smartbugs/smartbugs' },
  { label: 'GitHub', href: 'https://github.com/18-AlvinOti/OTISEC-audit-agent' },
  { label: 'HackenProof', href: 'https://hackenproof.com/' },
]

/** Routes that sit behind the access code — only these show the Lock (logout) button. */
const AUTHED_PATHS = new Set(['/', '/reports'])

export function BrandLockup({ compact = false }: { compact?: boolean }) {
  return (
    <span className="flex items-center gap-3 group shrink-0 whitespace-nowrap">
      <span className={`${compact ? 'w-8 h-8 rounded-lg' : 'w-9 h-9 rounded-xl'} bg-[#0B1F3A] border border-[#0B1F3A] flex items-center justify-center shadow-sm group-hover:bg-[#14325B] transition-colors`}>
        <ShieldCheck className={compact ? 'w-4 h-4 text-[#FBBF24]' : 'w-5 h-5 text-[#FBBF24]'} strokeWidth={2.2} />
      </span>
      <span className="flex flex-col">
        <span className="flex items-center gap-2">
          <span className="font-sans font-bold tracking-[0.14em] text-xs sm:text-sm text-[#0B1F3A]">OTISEC SENTINEL</span>
          {!compact && (
            <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#ECFDF5] text-[#059669] border border-[#A7F3D0]">V2.2</span>
          )}
        </span>
        {!compact && (
          <span className="font-mono text-[10px] font-semibold tracking-[0.18em] text-[#475569] uppercase">OTI SEC LTD.</span>
        )}
      </span>
    </span>
  )
}

/** Unified sticky institutional header — rendered on every page. Also hosts the site-wide quote drawer. */
export function SiteNav() {
  const { pathname } = useLocation()
  const onWorkbench = pathname === '/'
  const [popover, setPopover] = useState(false)
  const [mobile, setMobile] = useState(false)
  const popRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!popover) return
    const close = (e: MouseEvent) => {
      if (popRef.current && !popRef.current.contains(e.target as Node)) setPopover(false)
    }
    document.addEventListener('click', close)
    return () => document.removeEventListener('click', close)
  }, [popover])

  // On `/` section links are in-page anchors; elsewhere they navigate to the workbench page.
  const sectionHref = (hash: string) => (onWorkbench ? `#${hash}` : `/#${hash}`)

  return (
    <>
      <header className="sticky top-0 z-40 w-full border-b border-[#D8E0EA] bg-white/95 backdrop-blur-xl shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <Link to="/welcome" aria-label="OTISEC SENTINEL home">
            <BrandLockup />
          </Link>

          <nav className="hidden xl:flex items-center gap-4 whitespace-nowrap text-xs font-semibold tracking-wide text-[#334155]">
            {SECTION_LINKS.map(l => (
              <a key={l.hash} href={sectionHref(l.hash)} className="hover:text-[#0B1F3A] transition-colors">{l.label}</a>
            ))}

            <div className="relative" ref={popRef}>
              <button
                type="button"
                onClick={() => setPopover(v => !v)}
                aria-expanded={popover}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F4F6F9] hover:bg-[#EAEFF5] border border-[#D8E0EA] text-[#0B1F3A] transition-all cursor-pointer"
              >
                <span>Registries &amp; Docs</span>
                <ChevronDown className="w-3.5 h-3.5 text-[#475569]" />
              </button>

              {popover && (
                <div className="absolute right-0 mt-2 w-64 rounded-xl bg-white border border-[#D8E0EA] shadow-xl p-2 z-50">
                  <div className="px-2.5 py-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[#475569]">Institutional Knowledge Base</div>
                  {REGISTRIES.map(r => (
                    <a key={r.href} href={r.href} target="_blank" rel="noreferrer"
                      className="flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-medium text-[#0B1F3A] hover:bg-[#F4F6F9] transition-colors">
                      <span>{r.label}</span>
                      <span className="font-mono text-[10px] text-[#475569]">↗</span>
                    </a>
                  ))}
                  <div className="mt-1 pt-1 border-t border-[#D8E0EA]">
                    <div className="px-2.5 py-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[#475569]">Site</div>
                    {SITE_LINKS.map(l => (
                      <a key={l.href} href={l.href} onClick={() => setPopover(false)}
                        className="flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-medium text-[#0B1F3A] hover:bg-[#F4F6F9] transition-colors">
                        {l.label}
                      </a>
                    ))}
                  </div>
                  <div className="mt-1 pt-1 border-t border-[#D8E0EA]">
                    <AppearanceList />
                  </div>
                </div>
              )}
            </div>
          </nav>

          <div className="flex items-center gap-2.5">
            <a href={sectionHref('workbench')} className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap bg-[#ECFDF5] hover:bg-[#D1FAE5] text-[#059669] border border-[#A7F3D0] transition-all">
              <span className="w-1.5 h-1.5 rounded-full bg-[#059669] animate-pulse-live" />
              <span>Run Live Scan</span>
            </a>

            <button type="button" onClick={() => openQuoteDrawer('Full Manual Audit Retainer')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap bg-[#B45309] hover:bg-[#92400E] text-white shadow-bullion transition-all cursor-pointer">
              <Lock className="w-3.5 h-3.5 text-[#FDE68A]" strokeWidth={2.5} />
              <span className="hidden sm:inline">Book Audit Retainer</span>
              <span className="sm:hidden">Book</span>
            </button>

            {/* Smaller screens get the Appearance list in the menu instead. */}
            <ThemeToggle className="hidden lg:inline-flex" />

            {AUTHED_PATHS.has(pathname) && (
              <Form method="post" action="/logout" className="hidden md:block">
                <button type="submit" title="Lock session"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-[#475569] hover:text-[#BE123C] border border-[#D8E0EA] hover:border-[#FECDD3] bg-white transition-all cursor-pointer">
                  <LogOut className="w-3.5 h-3.5" /> <span className="xl:sr-only">Lock</span>
                </button>
              </Form>
            )}

            <button type="button" onClick={() => setMobile(v => !v)}
              className="xl:hidden p-2 rounded-xl bg-[#F4F6F9] border border-[#D8E0EA] text-[#0B1F3A] hover:bg-[#EAEFF5]" aria-label="Open navigation">
              {mobile ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobile && (
          <div className="xl:hidden border-t border-[#D8E0EA] bg-white px-4 py-4 space-y-3">
            <div className="grid grid-cols-2 gap-2 text-xs font-semibold text-[#0B1F3A]">
              {SECTION_LINKS.map(l => (
                <a key={l.hash} href={sectionHref(l.hash)} onClick={() => setMobile(false)} className="p-2.5 rounded-lg bg-[#F4F6F9] border border-[#D8E0EA]">{l.label}</a>
              ))}
            </div>
            <div className="pt-2 border-t border-[#D8E0EA] flex flex-wrap gap-1.5 font-mono text-[11px] font-semibold text-[#334155]">
              {SITE_LINKS.filter(l => !l.href.startsWith('/#')).map(l => (
                <a key={l.href} href={l.href} onClick={() => setMobile(false)} className="px-2.5 py-1 rounded bg-[#F4F6F9] border border-[#D8E0EA]">{l.label}</a>
              ))}
              {REGISTRIES.slice(0, 3).map(r => (
                <a key={r.href} href={r.href} target="_blank" rel="noreferrer" className="px-2.5 py-1 rounded bg-[#F4F6F9] border border-[#D8E0EA]">{r.label} ↗</a>
              ))}
            </div>
            <div className="pt-2 border-t border-[#D8E0EA]">
              <AppearanceList />
            </div>
            {AUTHED_PATHS.has(pathname) && (
              <Form method="post" action="/logout">
                <button type="submit" className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-[#BE123C] border border-[#FECDD3] bg-[#FFF1F2]">
                  <LogOut className="w-3.5 h-3.5" /> Lock session
                </button>
              </Form>
            )}
          </div>
        )}
      </header>

      <QuoteDrawer />
    </>
  )
}

const inputCls = 'w-full px-3.5 py-2.5 rounded-xl bg-[#F4F6F9] border border-[#D8E0EA] text-sm text-[#0B1F3A] placeholder-[#64748B] focus:outline-none focus:border-[#0B1F3A]'
const labelCls = 'block font-mono text-xs font-bold uppercase text-[#334155] mb-1.5'

/** Slide-over "Request Custom Audit Quote" form. No backend: submitting opens the visitor's
 *  mail client with the scope pre-filled, addressed to the engagement-desk inbox. */
function QuoteDrawer() {
  const [open, setOpen] = useState(false)
  const [scope, setScope] = useState('Full Manual Audit Retainer')
  const [summary, setSummary] = useState<Record<string, string> | null>(null)
  const [mailto, setMailto] = useState('')

  useEffect(() => onOpenQuote(s => { setScope(s); setSummary(null); setOpen(true) }), [])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  if (!open) return null

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    const details: Record<string, string> = {
      Scope: String(fd.get('scope') || ''),
      Architecture: String(fd.get('arch') || ''),
      Repository: String(fd.get('repo') || ''),
      'Estimated nSLOC': String(fd.get('nsloc') || ''),
      'Target launch': String(fd.get('launch') || ''),
      Contact: String(fd.get('contact') || ''),
    }
    const body = Object.entries(details).map(([k, v]) => `${k}: ${v}`).join('\n')
    const href = `mailto:${ENGAGEMENT_EMAIL}?subject=${encodeURIComponent(`Audit quote request — ${details.Scope}`)}&body=${encodeURIComponent(body)}`
    setSummary(details)
    setMailto(href)
    window.location.href = href
  }

  return (
    <div className="fixed inset-0 z-50 bg-[#0B1F3A]/60 backdrop-blur-sm flex justify-end" onClick={() => setOpen(false)}>
      <div role="dialog" aria-modal="true" aria-label="Request custom audit quote"
        className="w-full max-w-lg bg-white border-l border-[#D8E0EA] h-full overflow-y-auto p-6 sm:p-8 flex flex-col justify-between shadow-2xl"
        onClick={e => e.stopPropagation()}>
        <div>
          <div className="flex items-center justify-between pb-5 border-b border-[#D8E0EA]">
            <div>
              <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#B45309]">OTI SEC LTD. · Institutional Engagement Desk</div>
              <h3 className="font-display font-bold text-xl text-[#0B1F3A] mt-0.5">Request Custom Audit Quote</h3>
            </div>
            <button type="button" onClick={() => setOpen(false)} className="p-2 rounded-xl bg-[#F4F6F9] hover:bg-[#EAEFF5] text-[#475569] hover:text-[#0B1F3A] cursor-pointer" aria-label="Close quote drawer">
              <X className="w-5 h-5" />
            </button>
          </div>

          <form onSubmit={submit} className="mt-6 space-y-4">
            <div>
              <label className={labelCls} htmlFor="q-scope">Engagement Scope</label>
              <input id="q-scope" name="scope" type="text" value={scope} onChange={e => setScope(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#FFFBEB] border border-[#F59E0B] text-sm text-[#0B1F3A] font-bold focus:outline-none" />
            </div>
            <div>
              <label className={labelCls} htmlFor="q-arch">Protocol Architecture Type</label>
              <select id="q-arch" name="arch" className={inputCls}>
                <option value="Lending / Money Market">Lending / Money Market (Aave / Morpho / ERC-4626)</option>
                <option value="AMM / DEX / Uniswap V4 Hook">AMM / DEX / Uniswap V4 Hook</option>
                <option value="Bridge / L2 / Cross-Chain">Bridge / L2 / Cross-Chain Messaging</option>
                <option value="Staking / Restaking / Vault">Staking / Restaking / Institutional Vault</option>
              </select>
            </div>
            <div>
              <label className={labelCls} htmlFor="q-repo">Repository URL (GitHub / GitLab)</label>
              <input id="q-repo" name="repo" type="url" required placeholder="https://github.com/your-protocol/core-contracts" className={inputCls} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className={labelCls} htmlFor="q-nsloc">Estimated nSLOC</label>
                <input id="q-nsloc" name="nsloc" type="text" required placeholder="e.g., 3,500 nSLOC" className={inputCls} />
              </div>
              <div>
                <label className={labelCls} htmlFor="q-launch">Target Launch Date</label>
                <input id="q-launch" name="launch" type="date" required className={inputCls} />
              </div>
            </div>
            <div>
              <label className={labelCls} htmlFor="q-contact">Telegram Handle or Work Email</label>
              <input id="q-contact" name="contact" type="text" required placeholder="@founder_handle or security@protocol.xyz" className={inputCls} />
            </div>
            <button type="submit" className="w-full mt-2 inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl font-bold text-sm bg-[#B45309] hover:bg-[#92400E] text-white shadow-bullion transition-all cursor-pointer">
              <span>Submit Scope &amp; Get Fixed-Fee Proposal</span><span>→</span>
            </button>
          </form>

          {summary && (
            <div className="mt-6 p-5 rounded-2xl bg-[#ECFDF5] border border-[#A7F3D0] space-y-3">
              <div className="flex items-center gap-2 font-mono text-xs text-[#059669] font-bold">
                <span className="w-2 h-2 rounded-full bg-[#059669]" />
                <span>SCOPE DRAFTED · SEND THE EMAIL TO QUEUE IT</span>
              </div>
              <h4 className="font-display font-bold text-base text-[#0B1F3A]">Your Audit Proposal Dossier</h4>
              <div className="font-mono text-xs text-[#0B1F3A] space-y-1 bg-white p-3.5 rounded-xl border border-[#D8E0EA] break-words">
                {Object.entries(summary).map(([k, v]) => (
                  <div key={k}><span className="text-[#475569] font-bold">{k}:</span> {v}</div>
                ))}
              </div>
              <p className="text-xs text-[#334155]">
                Your mail app should have opened with this scope addressed to <strong>{ENGAGEMENT_EMAIL}</strong>.
                Didn't open? <a href={mailto} className="underline font-semibold text-[#0B1F3A]">Click here</a> or email us directly.
                A lead OTISEC auditor will reply with a fixed-fee timeline and preliminary V2.2 pre-scan.
              </p>
            </div>
          )}
        </div>

        <div className="pt-6 border-t border-[#D8E0EA] font-mono text-[11px] font-semibold text-[#475569] flex items-center justify-between">
          <span>Mutual NDA Protected by Default</span>
          <span>OTI SEC LTD.</span>
        </div>
      </div>
    </div>
  )
}
