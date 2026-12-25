/**
 * End-to-end verification through the real browser UI.
 *   BF_API_KEY=... node scripts/verify-ui.mjs
 *
 * Produces artifacts/ screenshots, artifacts/lighthouse.glb, and a JSON report.
 * The API key is read from the environment and never written to disk.
 */
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const BASE = process.env.BF_BASE ?? 'http://localhost:5174'
const KEY = process.env.BF_API_KEY
if (!KEY) {
  console.error('BF_API_KEY is required')
  process.exit(1)
}

const config = {
  baseUrl: 'https://api.particle.ai/v1',
  apiKey: KEY,
  model: 'deepseek-v4.1-flash',
  temperature: 0.3,
}

const artifacts = path.resolve('artifacts')
fs.mkdirSync(artifacts, { recursive: true })

const report = { base: BASE, startedAt: new Date().toISOString(), checks: {}, events: {} }
const errors = []

const browser = await chromium.launch()
try {
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
const page = await context.newPage()
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text())
})
page.on('pageerror', (e) => errors.push(`PAGEERROR ${e.message}`))
await page.addInitScript((cfg) => localStorage.setItem('blockforge.llm.v1', JSON.stringify(cfg)), config)
await page.goto(BASE, { waitUntil: 'networkidle' })
await page.waitForTimeout(1500)
await page.screenshot({ path: path.join(artifacts, '01-landing.png') })

const state = () => page.evaluate(() => window.__blockforge)
const waitIdle = (minOps = 1, timeout = 240000) =>
  page.waitForFunction(
    ([min]) => {
      const s = window.__blockforge
      return s && !s.streaming && s.ops.length >= min
    },
    [minOps],
    { timeout },
  )

// 1. Build prompt (a) through the UI.
report.events.buildStart = Date.now()
await page.locator('.example').first().click()
await page.waitForFunction(() => window.__blockforge?.ops.length > 0, null, { timeout: 120000 })
await page.waitForTimeout(2200)
await page.screenshot({ path: path.join(artifacts, '02-building.png') })
await waitIdle(6)
report.events.buildEnd = Date.now()
report.events.buildWallClockMs = report.events.buildEnd - report.events.buildStart

const built = await state()
report.checks.promptA = {
  objects: built.scene.objects.length,
  ops: built.ops.length,
  names: built.scene.objects.map((o) => `${o.name}:${o.primitive}`),
  title: built.scene.meta.title,
  environment: built.scene.meta.environment,
  hasTower: built.scene.objects.some((o) => /tower/i.test(o.name)),
  hasLampRoom: built.scene.objects.some((o) => /lamp/i.test(o.name)),
  hasBase: built.scene.objects.some((o) => /(base|cliff|plinth|rock)/i.test(o.name)),
  opSequence: built.ops.map((o) => `${o.seq}:${o.tool}:${o.ok ? 'ok' : 'rejected'}`),
  railCards: await page.locator('.op-card').count(),
}
await page.screenshot({ path: path.join(artifacts, '03-lighthouse.png') })

// 2. Single-object edit: +3 units on the tower.
const towerBefore = built.scene.objects.find((o) => /tower/i.test(o.name))
await page.locator('.composer-input').fill('Make the tower 3 units taller')
await page.locator('.composer-input').press('Enter')
await waitIdle(built.ops.length + 1)
const afterEdit = await state()
const towerAfter = afterEdit.scene.objects.find((o) => o.id === towerBefore?.id)
const changedObjects = afterEdit.scene.objects.filter((o) => {
  const before = built.scene.objects.find((b) => b.id === o.id)
  return JSON.stringify(before) !== JSON.stringify(o)
})
report.checks.edit = {
  towerBefore: towerBefore && { id: towerBefore.id, scale: towerBefore.scale, position: towerBefore.position },
  towerAfter: towerAfter && { id: towerAfter.id, scale: towerAfter.scale, position: towerAfter.position },
  deltaY: towerBefore && towerAfter ? Number((towerAfter.scale[1] - towerBefore.scale[1]).toFixed(3)) : null,
  changedObjectIds: changedObjects.map((o) => o.name),
  changedCount: changedObjects.length,
  cameraUnchanged: JSON.stringify(built.scene.camera) === JSON.stringify(afterEdit.scene.camera),
  lightsUnchanged: JSON.stringify(built.scene.lights) === JSON.stringify(afterEdit.scene.lights),
  newOps: afterEdit.ops.slice(built.ops.length).map((o) => `${o.tool}:${o.ok ? 'ok' : 'rejected'}`),
}
await page.screenshot({ path: path.join(artifacts, '04-edited.png') })

// 3. Critique mode asks for 3 concrete improvements and applies them.
const critiqueBefore = await state()
await page.locator('.critique-btn').click()
await page.waitForFunction(() => window.__blockforge?.streaming === true, null, { timeout: 30000 }).catch(() => {})
await waitIdle(critiqueBefore.ops.length + 1)
const critiqueAfter = await state()
report.checks.critique = {
  opsAdded: critiqueAfter.ops.length - critiqueBefore.ops.length,
  objectDelta: critiqueAfter.scene.objects.length - critiqueBefore.scene.objects.length,
  calls: critiqueAfter.ops.slice(critiqueBefore.ops.length).map((o) => `${o.tool}:${o.ok ? 'ok' : 'rejected'}`),
  narration: critiqueAfter.ops.filter((o) => o.tool === 'finish').at(-1)?.args?.why ?? null,
}
await page.screenshot({ path: path.join(artifacts, '05-critique.png') })

// 4. View modes.
await page.locator('.view-btn', { hasText: 'Top' }).click()
await page.waitForTimeout(900)
await page.screenshot({ path: path.join(artifacts, '06-topdown.png') })
report.checks.topDown = true
await page.locator('.view-btn', { hasText: 'Top' }).click()
await page.locator('.view-btn', { hasText: 'Wire' }).click()
await page.waitForTimeout(900)
await page.screenshot({ path: path.join(artifacts, '07-wireframe.png') })
report.checks.wireframe = true
await page.locator('.view-btn', { hasText: 'Wire' }).click()

// 5. Export GLB.
const beforeExport = await state()
const glbPath = path.join(artifacts, 'lighthouse.glb')
const [download] = await Promise.all([
  page.waitForEvent('download', { timeout: 60000 }),
  page.locator('.topbar-actions button', { hasText: 'Export GLB' }).click(),
])
await download.saveAs(glbPath)
const glbBytes = fs.statSync(glbPath).size
report.checks.export = {
  objects: beforeExport.scene.objects.length,
  file: 'artifacts/lighthouse.glb',
  bytes: glbBytes,
}
await page.waitForTimeout(500)

// 6. Re-import the exported GLB and compare counts.
await page.locator('input[type=file]').setInputFiles(glbPath)
await page.locator('.import-banner').waitFor({ timeout: 30000 })
const importedText = await page.locator('.import-count').innerText()
const importedCount = Number(importedText.replace(/[^0-9]/g, ''))
report.checks.reimport = {
  liveObjects: beforeExport.scene.objects.length,
  glbMeshes: importedCount,
  match: importedCount === beforeExport.scene.objects.length,
}
await page.screenshot({ path: path.join(artifacts, '08-glb-reimport.png') })
await page.locator('.import-banner .mini-btn').click()
await page.waitForTimeout(400)

// 7. Share URL round-trip with zero model calls.
const sharedSceneBefore = await state()
await page.locator('.topbar-actions button', { hasText: 'Share' }).click()
await page.locator('[data-testid="share-url"]').waitFor()
const shareUrl = await page.locator('[data-testid="share-url"]').inputValue()
report.checks.share = { urlLength: shareUrl.length, prefix: shareUrl.slice(shareUrl.indexOf('#s='), shareUrl.indexOf('#s=') + 8) }
fs.writeFileSync(path.join(artifacts, 'scene.json'), JSON.stringify(sharedSceneBefore.scene, null, 2))
await page.screenshot({ path: path.join(artifacts, '09-share.png') })
await page.locator('.share-panel .icon-btn').click()

const freshContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
const fresh = await freshContext.newPage()
const freshApiCalls = []
fresh.on('request', (r) => {
  const url = r.url()
  if (url.includes('/api/')) freshApiCalls.push(url)
})
await fresh.goto(shareUrl, { waitUntil: 'networkidle' })
await fresh.waitForTimeout(2600)
const sharedState = await fresh.evaluate(() => window.__blockforge)
const apiRequestsAtSnapshot = [...freshApiCalls]
report.checks.shareRoundTrip = {
  shared: sharedState?.shared,
  objects: sharedState?.scene.objects.length,
  ops: sharedState?.ops.length,
  cameraEqual: JSON.stringify(sharedState?.scene.camera) === JSON.stringify(sharedSceneBefore.scene.camera),
  fogEqual: JSON.stringify(sharedState?.scene.fog) === JSON.stringify(sharedSceneBefore.scene.fog),
  lightsEqual: JSON.stringify(sharedState?.scene.lights) === JSON.stringify(sharedSceneBefore.scene.lights),
  objectsEqual: JSON.stringify(sharedState?.scene.objects) === JSON.stringify(sharedSceneBefore.scene.objects),
  apiRequestsAtSnapshot,
  zeroModelCalls: apiRequestsAtSnapshot.length === 0,
}
await fresh.screenshot({ path: path.join(artifacts, '10-shared.png') })

// 8. Remix attaches a fresh session.
await fresh.locator('.remix').click()
await fresh.waitForFunction(() => window.__blockforge?.shared === false && !!window.__blockforge?.sessionId, null, { timeout: 30000 })
const remixed = await fresh.evaluate(() => window.__blockforge)
report.checks.remix = { sessionId: remixed.sessionId, shared: remixed.shared, objects: remixed.scene.objects.length }

// 9. Rejected calls visible in the rail, then a successful retry.
const beforeReject = (await state()).ops.length
await page
  .locator('.composer-input')
  .fill(
    'Deliberately call add_object once with material color "blue" and scale [1,0,1]. Read the zod error and path, then retry with a valid hex color and scale [1,1,1]. Finish.',
  )
await page.locator('.composer-input').press('Enter')
await page.waitForFunction(
  (n) => window.__blockforge && !window.__blockforge.streaming && window.__blockforge.ops.length > n,
  beforeReject,
  { timeout: 180000 },
)
const rejected = await state()
const rejectedOps = rejected.ops.filter((o) => !o.ok)
report.checks.rejection = {
  rejectedCount: rejectedOps.length,
  rejectedCards: await page.locator('.op-card.accent-reject').count(),
  paths: [...new Set(rejectedOps.map((o) => o.path))],
  messages: [...new Set(rejectedOps.map((o) => o.error))],
  recovered: rejected.ops.slice(beforeReject).some((o) => o.ok && o.tool === 'add_object'),
}
await page.screenshot({ path: path.join(artifacts, '11-rejection.png') })

} catch (error) {
  report.failure = error instanceof Error ? error.stack ?? error.message : String(error)
  errors.push(String(error))
} finally {
  report.errors = errors
  report.finishedAt = new Date().toISOString()
  fs.writeFileSync(path.join(artifacts, 'verify-report.json'), JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report, null, 2))
  await browser.close()
}
