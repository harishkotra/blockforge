/**
 * Records a ~20 second iterative-edit session from the shared lighthouse scene.
 *   BF_API_KEY=... node scripts/record-iteration.mjs
 * Output: artifacts/iterative-edit.webm
 */
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'
import LZString from 'lz-string'

const BASE = process.env.BF_BASE ?? 'http://localhost:5174'
const KEY = process.env.BF_API_KEY
if (!KEY) {
  console.error('BF_API_KEY is required')
  process.exit(1)
}

const scene = JSON.parse(fs.readFileSync('artifacts/scene.json', 'utf8'))
const shareUrl = `${BASE}/#s=${LZString.compressToEncodedURIComponent(JSON.stringify(scene))}`
const artifacts = path.resolve('artifacts')
const videoDir = path.join(artifacts, 'video-raw')
fs.rmSync(videoDir, { recursive: true, force: true })
fs.mkdirSync(videoDir, { recursive: true })

const browser = await chromium.launch()
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
  recordVideo: { dir: videoDir, size: { width: 1440, height: 900 } },
})
const page = await context.newPage()
await page.addInitScript(
  (cfg) => localStorage.setItem('blockforge.llm.v1', JSON.stringify(cfg)),
  { baseUrl: 'https://api.particle.ai/v1', apiKey: KEY, model: 'deepseek-v4.1-flash', temperature: 0.3 },
)
await page.goto(shareUrl, { waitUntil: 'networkidle' })
await page.waitForTimeout(2600)

// Remix attaches a fresh agent to the shared scene.
await page.locator('.remix').click()
await page.waitForFunction(() => window.__blockforge?.sessionId && window.__blockforge?.shared === false, null, {
  timeout: 30000,
})
await page.waitForTimeout(700)

const idle = async (min, timeout = 200000) =>
  page.waitForFunction(
    ([n]) => window.__blockforge && !window.__blockforge.streaming && window.__blockforge.ops.length >= n,
    [min],
    { timeout },
  )

// Edit 1: make the tower taller.
let ops = (await page.evaluate(() => window.__blockforge.ops.length)) ?? 0
await page.locator('.composer-input').fill('Make the tower 3 units taller')
await page.locator('.composer-input').press('Enter')
await idle(ops + 1)
await page.waitForTimeout(1200)
await page.screenshot({ path: path.join(artifacts, '12-recording-edit.png') })

// Edit 2: add fog and a warmer key light.
ops = await page.evaluate(() => window.__blockforge.ops.length)
await page.locator('.composer-input').fill('Add fog and make the key light warmer')
await page.locator('.composer-input').press('Enter')
await idle(ops + 1)
await page.waitForTimeout(1400)

// Show top-down and wireframe.
await page.locator('.view-btn', { hasText: 'Top' }).click()
await page.waitForTimeout(1500)
await page.locator('.view-btn', { hasText: 'Top' }).click()
await page.locator('.view-btn', { hasText: 'Wire' }).click()
await page.waitForTimeout(2200)
await page.locator('.view-btn', { hasText: 'Wire' }).click()
await page.waitForTimeout(1200)

const elapsed = await page.evaluate(() => window.__blockforge.elapsed)
const finalOps = await page.evaluate(() => window.__blockforge.ops.length)
await context.close()
await browser.close()

const files = fs.readdirSync(videoDir).filter((f) => f.endsWith('.webm'))
if (!files.length) throw new Error('no video produced')
const src = path.join(videoDir, files[0])
const out = path.join(artifacts, 'iterative-edit.webm')
fs.copyFileSync(src, out)
console.log(JSON.stringify({ video: out, bytes: fs.statSync(out).size, ops: finalOps, elapsed }, null, 2))
