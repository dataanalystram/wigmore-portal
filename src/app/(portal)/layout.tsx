import type { Metadata } from 'next'
import './portal.css'
export const metadata: Metadata = { title: { default: 'Wigmore portal', template: '%s · Wigmore portal' }, description: 'Start from the outcome you need: discovery, recommendation, roadmap and proposal in one workspace.', robots: { index: false } }
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en-GB"><body>{children}</body></html>
}
