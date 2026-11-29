import { BrandLockup, SITE_LINKS } from './SiteNav'
import { openQuoteDrawer } from '@/lib/quote'

/** Institutional site footer — rendered on every page. */
export function SiteFooter() {
  return (
    <footer className="mt-auto border-t border-[#D8E0EA] bg-[#EAEFF5] py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-6">
        <div className="flex flex-col sm:flex-row items-center gap-3 text-center sm:text-left">
          <BrandLockup compact />
          <span className="hidden sm:inline text-[#94A3B8]">·</span>
          <span className="font-mono text-xs font-semibold text-[#475569]">OTI SEC LTD. · THRAGG-OTI ENGINE V2.2</span>
        </div>

        <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white border border-[#D8E0EA] font-mono text-xs font-semibold text-[#0B1F3A] whitespace-nowrap">
          <span className="w-2 h-2 rounded-full bg-[#059669] animate-pulse-live" />
          <span>All 12 Audit Agents Operational</span>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-5 text-xs font-semibold text-[#334155]">
          {SITE_LINKS.map(l => (
            <a key={l.href} href={l.href} className="hover:text-[#0B1F3A] transition-colors">{l.label}</a>
          ))}
          <button type="button" onClick={() => openQuoteDrawer('Full Manual Audit Retainer')} className="text-[#B45309] hover:text-[#92400E] font-bold cursor-pointer">
            Book Retainer
          </button>
        </div>
      </div>
      <div className="max-w-7xl mx-auto mt-6 text-center font-mono text-[11px] text-[#64748B]">
        OTISEC SENTINEL · Thragg-oti · OTI SEC LTD. — Digital Shield Africa · Secure Tomorrow Now
      </div>
    </footer>
  )
}
