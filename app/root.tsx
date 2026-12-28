import { Links, Meta, Outlet, Scripts, ScrollRestoration, useLocation } from 'react-router'
import type { Route } from './+types/root'
import './app.css'
import './theme-dark.css'
import { THEME_INIT_SCRIPT } from './components/ThemeTransition'
import { absoluteUrl } from './lib/site'

export function meta(_: Route.MetaArgs) {
  return [
    { title: 'OTISEC SENTINEL — Smart Contract Auditor' },
    {
      name: 'description',
      content:
        'Multi-phase smart contract security auditor by Thragg-oti. Business logic vulnerability detection with probability models, Aave V3 checklist, and SmartBugs vulnerability matrix.',
    },
    { name: 'keywords', content: 'smart contract audit, solidity security, DeFi security, Aave V3, vulnerability scanner, Thragg-oti' },
    { property: 'og:title', content: 'OTISEC SENTINEL' },
    { property: 'og:description', content: 'Elite smart contract security auditor — Thragg-oti' },
    { property: 'og:type', content: 'website' },
  ]
}

export function links() {
  return [
    { rel: 'icon', type: 'image/png', sizes: '32x32', href: '/favicon-32.png' },
    { rel: 'icon', type: 'image/png', sizes: '16x16', href: '/favicon-16.png' },
    { rel: 'apple-touch-icon', href: '/app-icon-512.png' },
  ]
}

export function Layout({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation()
  const canonical = absoluteUrl(pathname)
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <link rel="canonical" href={canonical} />
        <meta property="og:url" content={canonical} />
        <meta property="og:site_name" content="OTISEC SENTINEL" />
        <meta property="og:image" content={absoluteUrl('/otisec-logo.jpg')} />
        <meta property="og:image:width" content="1248" />
        <meta property="og:image:height" content="832" />
        <meta name="twitter:card" content="summary_large_image" />
        <Meta />
        <Links />
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  )
}

export default function App() {
  return <Outlet />
}
