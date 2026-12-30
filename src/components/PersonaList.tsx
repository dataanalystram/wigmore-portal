import type { Persona } from '@/auth/devPersonas'
/**
 * DEVELOPMENT ONLY. A server-rendered form, not a client component, so nothing of the persona switcher ever
 * reaches `.next/static` (a client component imported by a page is bundled even when the page never renders it;
 * the CI client-bundle scan caught that in run 52788789599). Posts to /auth/dev, which 404s in production builds.
 */
export function PersonaList({ personas, next }: { personas: Persona[]; next: string }) {
  return (
    <form method="post" action="/auth/dev" data-testid="persona-form">
      <input type="hidden" name="next" value={next} />
      <ul className="personas" data-testid="persona-list">
        {personas.map((p) => (
          <li key={p.key}><button type="submit" name="persona" value={p.key} data-testid={`persona-${p.key}`}>
            <span><strong>{p.name}</strong><span className="xs muted">{p.org}</span></span>
            <span className="r">{p.role}</span><span className="small muted scn">{p.scenario}</span>
            <span aria-hidden="true" className="dim">→</span>
          </button></li>))}
      </ul>
    </form>
  )
}
