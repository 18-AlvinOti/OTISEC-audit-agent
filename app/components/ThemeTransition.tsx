import { useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
import { Check, Moon, Sun } from 'lucide-react'

const STORAGE_KEY = 'otisec-theme'
const listeners = new Set<() => void>()

/** Inlined in <head> so a saved dark theme is applied before first paint. */
export const THEME_INIT_SCRIPT = `try{if(localStorage.getItem('${STORAGE_KEY}')==='dark')document.documentElement.classList.add('dark')}catch(e){}`

const isDark = () => document.documentElement.classList.contains('dark')

function apply(dark: boolean) {
  document.documentElement.classList.toggle('dark', dark)
  listeners.forEach(l => l())
}

/** Storage can be blocked (private mode); the theme then lasts for the page view. */
function readSaved() {
  try { return localStorage.getItem(STORAGE_KEY) } catch { return null }
}
function save(dark: boolean) {
  try { localStorage.setItem(STORAGE_KEY, dark ? 'dark' : 'light') } catch { /* see above */ }
}

/** Follow theme changes made in other tabs. */
function onStorage(e: StorageEvent) {
  if (e.key === STORAGE_KEY) apply(e.newValue === 'dark')
}

function subscribe(listener: () => void) {
  if (listeners.size === 0) {
    window.addEventListener('storage', onStorage)
    // React may have rebuilt <html> while recovering from a hydration mismatch.
    if (readSaved() === 'dark' && !isDark()) document.documentElement.classList.add('dark')
  }
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) window.removeEventListener('storage', onStorage)
  }
}

/** Switch theme, revealing the new one in a circle that grows from `origin`. */
function setTheme(dark: boolean, origin: Element) {
  if (dark === isDark()) return
  save(dark)

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (reduced || !('startViewTransition' in document)) {
    apply(dark)
    return
  }

  const root = document.documentElement
  const box = origin.getBoundingClientRect()
  const x = box.left + box.width / 2
  const y = box.top + box.height / 2
  const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y))

  root.classList.add('theme-switching')
  const transition = document.startViewTransition(() => flushSync(() => apply(dark)))
  transition.ready
    .then(() => root.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
      { duration: 500, easing: 'ease-in-out', pseudoElement: '::view-transition-new(root)' },
    ))
    .catch(() => { /* transition skipped (e.g. hidden tab); the theme is applied regardless */ })
  transition.finished.finally(() => root.classList.remove('theme-switching'))
}

export function useDark() {
  return useSyncExternalStore(subscribe, isDark, () => false)
}

/** Header sun/moon button. */
export function ThemeToggle({ className = '' }: { className?: string }) {
  const dark = useDark()
  const label = dark ? 'Switch to light theme' : 'Switch to dark theme'
  const ThemeIcon = dark ? Sun : Moon
  return (
    <button type="button" aria-label={label} title={label} onClick={e => setTheme(!dark, e.currentTarget)}
      className={`items-center justify-center p-2 rounded-xl bg-[#F4F6F9] hover:bg-[#EAEFF5] border border-[#D8E0EA] text-[#0B1F3A] transition-all cursor-pointer ${className}`}>
      <ThemeIcon className="w-4 h-4" />
    </button>
  )
}

/** "Appearance" list: Light / Dark rows with a check on the current theme. */
export function AppearanceList() {
  const dark = useDark()
  return (
    <div role="group" aria-label="Appearance">
      <div className="px-2.5 py-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[#475569]">Appearance</div>
      {[{ title: 'Light', value: false }, { title: 'Dark', value: true }].map(o => (
        <button key={o.title} type="button" aria-pressed={dark === o.value} onClick={e => setTheme(o.value, e.currentTarget)}
          className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-medium text-[#0B1F3A] hover:bg-[#F4F6F9] transition-colors cursor-pointer">
          <span>{o.title}</span>
          {dark === o.value && <Check className="w-3.5 h-3.5 text-[#059669]" strokeWidth={2.5} />}
        </button>
      ))}
    </div>
  )
}
