import type { Config } from 'tailwindcss'

const config: Config = {
  content: [
    './app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      fontFamily: {
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'monospace'],
        sans: ['"IBM Plex Sans"', 'system-ui', 'sans-serif'],
        display: ['Newsreader', 'Georgia', 'serif'],
      },
      // Named type scale — mirrors the --text-* tokens in app.css so the scale is
      // enforceable as utilities (text-nano … text-label) instead of arbitrary text-[Npx].
      fontSize: {
        nano: '9px',
        micro: '10px',
        tiny: '11px',
        label: '12px',
        code: '12px',
      },
      boxShadow: {
        ledger: '0 10px 30px -10px rgba(11, 31, 58, 0.08), 0 1px 3px rgba(11, 31, 58, 0.05)',
        workbench: '0 24px 60px -15px rgba(11, 31, 58, 0.14), 0 0 0 1px #D8E0EA',
        bullion: '0 8px 24px -4px rgba(180, 83, 9, 0.28)',
        signal: '0 8px 24px -4px rgba(5, 150, 105, 0.24)',
      },
      colors: {
        teal: {
          50: '#E1F5EE', 100: '#9FE1CB', 200: '#5DCAA5',
          400: '#1D9E75', 600: '#0F6E56', 800: '#085041', 900: '#04342C'
        },
        coral: { 50: '#FAECE7', 200: '#F0997B', 400: '#D85A30', 600: '#993C1D' },
        amber: { 50: '#FAEEDA', 200: '#EF9F27', 400: '#BA7517', 600: '#854F0B' },
        indigo: { 50: '#EEEDFE', 200: '#AFA9EC', 400: '#7F77DD', 600: '#534AB7' },
      }
    },
  },
  plugins: [],
}
export default config
