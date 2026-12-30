import { notFound, redirect } from 'next/navigation'
export const dynamic = 'force-dynamic'
import { getActor } from '@/auth/actor'
import { proposalDetail } from '@/portal/services'
/** Review lives on the journey's proposal tab (one rendering of a proposal); this route resolves and authorises. */
export default async function ProposalReview({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const actor = await getActor()
  if (!actor) redirect(`/sign-in?next=/internal/proposals/${id}`)
  const d = await proposalDetail(actor, id)
  if (!d) notFound()
  redirect(`/workspace/journeys/${d.journey.id}?tab=proposal`)
}
