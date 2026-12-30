import type { Metadata } from 'next'
import { connection } from 'next/server'
import { Inter, JetBrains_Mono } from 'next/font/google'
import './portal.css'
// Self-hosted at build time by next/font: no request to Google from the browser.
const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' })
const mono = JetBrains_Mono({ subsets: ['latin'], variable: '--font-mono', display: 'swap' })
export const metadata: Metadata = { title: { default: 'Wigmore portal', template: '%s · Wigmore portal' }, description: 'Start from the outcome you need: discovery, recommendation, roadmap and proposal in one workspace.', robots: { index: false } }
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  await connection() // every page renders per request, so each response carries its own CSP nonce (src/proxy.ts)
  return <html lang="en-GB" className={`${inter.variable} ${mono.variable}`}><body>{children}</body></html>
}
