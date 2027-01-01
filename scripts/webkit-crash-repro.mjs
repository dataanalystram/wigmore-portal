// Diagnostic, NOT a gate (M11 item 8, WebKit "Runner controls" page crash).
// Isolates which ingredient crashes Playwright 1.56.1's WebKit (26.0, build 2215) on Linux:
// a history.pushState entry, page.reload(), the next page.goto(), and cross-document view transitions
// Run 53045658448 (dd9309b): variants A–H crashed 0/16, so the bare pushState sequence of the upstream report does not
// reproduce here; I–K replay the suite's own sequence (Next client navigation, an answer save, then reload).
// (`@view-transition { navigation: auto }` in src/app/(portal)/portal.css).
// Each variant runs in a fresh browser; browser stderr is scanned for the upstream assertion
// ("optional:479 … _M_is_engaged") reported in microsoft/playwright#37766 and #43949.
// Writes test-results/webkit-crash-repro.json. Always exits 0: the e2e suites are the gate, this explains them.
import { webkit } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'

const BASE = process.env.E2E_BASE_URL ?? 'http://localhost:3000'
const REPEAT = 2
const html = (vt) => `<!doctype html><title>t</title>${vt ? '<style>@view-transition { navigation: auto; }</style>' : ''}<p>hi</p>`
const NO_VT = () => { const s = document.createElement('style'); s.textContent = '@view-transition { navigation: none; }'; (document.head ?? document.documentElement).appendChild(s) }

const variants = [
  { id: 'A', desc: 'static page: pushState → reload → goto', static: true, vt: false, history: 'push', refresh: 'reload' },
  { id: 'B', desc: 'static page: replaceState → reload → goto', static: true, vt: false, history: 'replace', refresh: 'reload' },
  { id: 'C', desc: 'static page with @view-transition: pushState → reload → goto', static: true, vt: true, history: 'push', refresh: 'reload' },
  { id: 'D', desc: 'static page with @view-transition: no history call → reload → goto', static: true, vt: true, history: 'none', refresh: 'reload' },
  { id: 'E', desc: 'app (portal.css, view transitions on): pushState → reload → goto', static: false, history: 'push', refresh: 'reload' },
  { id: 'F', desc: 'app with view transitions forced off (navigation: none): pushState → reload → goto', static: false, noVt: true, history: 'push', refresh: 'reload' },
  { id: 'G', desc: 'app (view transitions on): pushState → goto(same url) → goto', static: false, history: 'push', refresh: 'goto-self' },
  { id: 'H', desc: 'app (view transitions on): no history call → reload → goto', static: false, history: 'none', refresh: 'reload' },
  // The suite's own sequence (Runner controls), with Next's client navigation instead of a bare pushState.
  { id: 'I', desc: 'app flow: start objective (client nav to /discover) → answer one → reload → goto journey', flow: true, refresh: 'reload' },
  { id: 'J', desc: 'app flow as I, view transitions forced off (navigation: none)', flow: true, noVt: true, refresh: 'reload' },
  { id: 'K', desc: 'app flow as I, reload replaced by goto(same url) (the suite\'s WebKit workaround)', flow: true, refresh: 'goto-self' },
]

async function once(v) {
  const stderr = []
  const browser = await webkit.launch({ logger: { isEnabled: (n) => n === 'browser', log: (_n, _s, m) => { stderr.push(String(m)) } } })
  let crashed = false; let error = null
  try {
    const ctx = await browser.newContext({ baseURL: BASE })
    if (!v.static || v.flow) { const r = await ctx.request.post('/auth/dev', { headers: { origin: BASE, 'content-type': 'application/json' }, data: { persona: 'alex' } }); if (!r.ok()) throw new Error(`dev sign-in ${r.status()}`) }
    if (v.noVt) await ctx.addInitScript(NO_VT)
    const page = await ctx.newPage(); page.on('crash', () => { crashed = true })
    if (v.static) await page.route('http://repro.test/**', (r) => r.fulfill({ contentType: 'text/html', body: html(v.vt) }))
    if (v.flow) {
      const hydrated = () => page.waitForSelector('html[data-hydrated]', { state: 'attached', timeout: 15000 })
      await page.goto('/explore/improve-education'); await hydrated()
      await page.click('[data-testid="start-improve-education"]'); await page.waitForURL('**/discover'); await page.waitForSelector('[data-testid="question-form"]')
      const id = page.url().split('/journeys/')[1].split('/')[0]
      await page.click('[data-testid="choice-other"]'); await page.click('[data-testid="question-next"]')
      await page.waitForFunction(() => document.querySelector('[data-testid="question-form"]')?.getAttribute('data-qid') === 'audiences')
      if (v.refresh === 'reload') await page.reload(); else await page.goto(page.url())
      await page.waitForSelector('[data-testid="question-form"]'); await hydrated()
      await page.goto(`/workspace/journeys/${id}`, { timeout: 20000 })
    } else {
    const a = v.static ? 'http://repro.test/a' : '/explore/improve-education'
    const b = v.static ? 'http://repro.test/b' : '/workspace'
    await page.goto(a)
    if (v.history === 'push') await page.evaluate(() => history.pushState({}, '', location.pathname + '?x=1'))
    if (v.history === 'replace') await page.evaluate(() => history.replaceState({}, '', location.pathname + '?x=1'))
    if (v.refresh === 'reload') await page.reload(); else await page.goto(page.url())
    await page.goto(b, { timeout: 20000 })
    }
    await ctx.close()
  } catch (e) { error = String(e?.message ?? e).split('\n')[0].slice(0, 200) }
  await browser.close().catch(() => {})
  const assertion = stderr.some((l) => /_M_is_engaged|optional:479/.test(l))
  return { crashed: crashed || /crash/i.test(error ?? ''), error, upstreamAssertion: assertion, stderrTail: stderr.filter((l) => /assert|crash|error/i.test(l)).slice(-3) }
}

const out = { at: new Date().toISOString(), webkit: webkit.name(), base: BASE, results: [] }
for (const v of variants) {
  const runs = []
  for (let i = 0; i < REPEAT; i++) runs.push(await once(v))
  const crashes = runs.filter((r) => r.crashed).length
  out.results.push({ ...v, runs, crashes, of: REPEAT })
  console.log(`webkit-crash-repro ${v.id}: ${crashes}/${REPEAT} crashed${runs.some((r) => r.upstreamAssertion) ? ' (upstream optional:479 assertion in stderr)' : ''}${runs.find((r) => r.error && !r.crashed) ? ` [other error: ${runs.find((r) => r.error && !r.crashed).error}]` : ''} — ${v.desc}`)
}
mkdirSync('test-results', { recursive: true })
writeFileSync('test-results/webkit-crash-repro.json', JSON.stringify(out, null, 2))
