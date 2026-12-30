import Link from 'next/link'
import { Shell } from '@/components/Shell'
import { getActor } from '@/auth/actor'
/** Uniform "not available": the same for missing and not-permitted records, so nothing leaks (board 18). */
export default async function NotFound() {
  const actor = await getActor().catch(() => null)
  return <Shell actor={actor}><div className="container state-page" data-testid="not-available">
    <p className="code">404 · Not available</p><h1>This page is not available to you</h1>
    <p>It may not exist, or your account may not have access to it. Access is granted per organisation and per journey.</p>
    <Link className="btn btn-secondary" href={actor ? '/workspace' : '/'}>{actor ? 'Back to your workspace' : 'Back to objectives'}</Link>
  </div></Shell>
}
