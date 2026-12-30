import { v } from '@/lib/validate'
import { handler } from '@/portal/api'
import { objectives } from '@/portal/config'
import { classifyText } from '@/integration/local'
/** Public: deterministic keyword classification of a free-text objective. Nothing is stored. */
export const POST = handler(v.object({ text: v.string({ min: 3, max: 500 }) }), async (_a, b) => {
  const objs = await objectives()
  const matches = classifyText(b.text, objs).slice(0, 3).map((m) => ({ ...m, title: objs.find((o) => o.key === m.objectiveKey)?.title }))
  return { source: 'seeded-deterministic', matches }
}, { public: true, limit: { max: 30, windowMs: 60_000 } })
