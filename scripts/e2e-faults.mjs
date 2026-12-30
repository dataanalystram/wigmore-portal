/**
 * Error-state e2e: run by CI AFTER the database container has been stopped (real fault, no test hooks in the app).
 * Checks the error boundary renders, is accessible, its retry and workspace controls work, at three breakpoints.
 * Appends its results to test-results/e2e-faults.json. Exit 1 on any failure.
 */
import { chromium } from 'playwright'
import AxeBuilder from '@axe-core/playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
const BASE = process.env.BASE ?? 'http://localhost:3000'
mkdirSync('screenshots/preview', { recursive: true }); mkdirSync('test-results', { recursive: true })
const browser = await chromium.launch()
const results = []
const expect = (c, m) => { if (!c) throw new Error(m) }
for (const [w, h, tag] of [[1440, 900, 'desktop'], [834, 1112, 'tablet'], [390, 844, 'mobile']]) {
  const name = `Error state (database down) at ${tag}: boundary, retry, workspace link, axe`
  try {
    const ctx = await browser.newContext({ baseURL: BASE, viewport: { width: w, height: h }, reducedMotion: 'reduce' })
    const r = await ctx.request.post('/auth/dev', { headers: { origin: BASE, 'content-type': 'application/json' }, data: { persona: 'sam' } })
    expect(r.ok(), `sign-in works without the database (cookie only): ${r.status()}`)
    const page = await ctx.newPage()
    const res = await page.goto('/workspace'); await page.waitForSelector('[data-testid="error-state"]', { timeout: 20000 })
    console.log(`       HTTP status with database down at ${tag}: ${res.status()}`)
    const body = await page.locator('[data-testid="error-state"]').textContent()
    expect(!/ECONNREFUSED|postgres|stack|at \w+ \(/i.test(body), 'no internal error detail leaked')
    const ax = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
    const bad = ax.violations.filter((v) => ['serious', 'critical'].includes(v.impact))
    expect(bad.length === 0, `axe: ${bad.map((v) => v.id).join(', ')}`)
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); expect(over <= 1, `overflow ${over}px`)
    await page.screenshot({ path: `screenshots/preview/15-error-state-${tag}.png` })
    await page.click('[data-testid="error-retry"]'); await page.waitForSelector('[data-testid="error-state"]', { timeout: 15000 }) // still down → stays on the boundary, no crash
    await page.click('[data-testid="error-state"] a[href="/workspace"]'); await page.waitForSelector('[data-testid="error-state"]', { timeout: 20000 })
    await ctx.close(); results.push({ name, ok: true }); console.log(`  ok   ${name}`)
  } catch (e) { results.push({ name, ok: false, error: String(e?.message ?? e).slice(0, 400) }); console.log(`  FAIL ${name}\n       ${String(e?.message ?? e).split('\n')[0]}`) }
}
const failed = results.filter((r) => !r.ok).length
writeFileSync('test-results/e2e-faults.json', JSON.stringify({ at: new Date().toISOString(), passed: results.length - failed, failed, results }, null, 2))
console.log(`\nE2E faults: ${results.length - failed} passed, ${failed} failed`)
await browser.close(); process.exit(failed ? 1 : 0)
