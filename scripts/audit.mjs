import { chromium } from 'playwright'
const BASE = process.env.BF_BASE ?? 'http://localhost:5174'
const browser = await chromium.launch()

// Unconfigured first visit: settings should auto-open.
const c1 = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const p1 = await c1.newPage()
await p1.goto(BASE, { waitUntil: 'networkidle' })
await p1.waitForTimeout(800)
console.log('settings auto-open (no key):', await p1.locator('.settings-panel').count())
await p1.screenshot({ path: 'docs/settings.jpg', type: 'jpeg', quality: 88, fullPage: false })

// Real failed connection test.
await p1.locator('#apiKey').fill('definitely-not-a-key')
await p1.locator('#model').fill('deepseek-v4.1-flash')
await p1.locator('.test-block .secondary-btn').click()
await p1.locator('.test-result').waitFor({ timeout: 40000 })
console.log('test result:', (await p1.locator('.test-result').innerText()).replace(/\n/g, ' | ').slice(0, 260))
await p1.screenshot({ path: 'docs/test-error.jpg', type: 'jpeg', quality: 88 })

// Layout audit on a configured page.
const c2 = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const p2 = await c2.newPage()
const errors = []
p2.on('pageerror', e => errors.push(e.message))
await p2.goto(BASE, { waitUntil: 'networkidle' })
await p2.waitForTimeout(800)
const layout = await p2.evaluate(() => {
  const rect = (sel) => { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height } }
  return {
    viewport: { w: innerWidth, h: innerHeight },
    docScroll: { w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight },
    topbar: rect('.topbar'), rail: rect('.rail'), stage: rect('.stage'),
    composer: rect('.composer'), landing: rect('.landing'), viewControls: rect('.view-controls'),
    canvas: rect('canvas'),
    overflow: document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight,
  }
})
console.log('layout:', JSON.stringify(layout, null, 1))
console.log('page errors:', errors)
await browser.close()
