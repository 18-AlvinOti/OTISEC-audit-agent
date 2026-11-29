/** Public engagement-desk inbox (same address listed on /about). */
export const ENGAGEMENT_EMAIL = 'otisec@icloud.com'

const EVENT = 'otisec:open-quote'

/** Open the site-wide "Request Custom Audit Quote" drawer (rendered by SiteNav) from anywhere. */
export function openQuoteDrawer(scope = 'Full Manual Audit Retainer') {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent<string>(EVENT, { detail: scope }))
}

export function onOpenQuote(handler: (scope: string) => void) {
  const listener = (e: Event) => handler((e as CustomEvent<string>).detail)
  window.addEventListener(EVENT, listener)
  return () => window.removeEventListener(EVENT, listener)
}
