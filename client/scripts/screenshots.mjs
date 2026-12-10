// Takes the screenshots used by the welcome tour (src/components/WelcomeTour.tsx) from a demo
// account that has plenty of data, in light and dark mode, at phone size.
//
//   npm run screenshots
//
// Reads APP_URL, DEMO_EMAIL and DEMO_PASSWORD from the environment or from the project's .env file
// (which git ignores). You can also pass them inline: DEMO_EMAIL=... DEMO_PASSWORD=... npm run screenshots
//
// Needs the app to be running (npm run dev) or deployed, and a one-time `npx playwright install chromium`.
// Optional:
//   EVENT_NAME=Gym   picks which event page is shown (default: the first one listed).
//   OUT_DIR=...      where the images go (default: public/onboarding, which the tour uses).
//
// Each picture is cropped to the part of the screen the slide talks about (no app header or tab
// bar), and the thing being described is ringed in the app's purple.
// Nothing is changed in the account: the AI dialog is opened and typed into, but never submitted.
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

const { APP_URL = 'http://localhost:5173', DEMO_EMAIL, DEMO_PASSWORD, EVENT_NAME, OUT_DIR } = process.env
if (!DEMO_EMAIL || !DEMO_PASSWORD) {
  console.error('Set DEMO_EMAIL and DEMO_PASSWORD (a demo account with data).')
  process.exit(1)
}

const outDir = path.resolve(process.cwd(), OUT_DIR ?? path.resolve(import.meta.dirname, '../public/onboarding'))
fs.mkdirSync(outDir, { recursive: true })

// Narrow on purpose: when the picture is shown at the width of the tour dialog, text is close to
// its real size. Tall, so nothing needs scrolling and every position is a page position.
const VIEWPORT = { width: 360, height: 1300 }
const PAD = 14

async function settle(page) {
  await page.waitForLoadState('networkidle').catch(() => {})
  await page.waitForTimeout(800)
}

async function signIn(page) {
  await page.goto(APP_URL)
  await page.locator('#email').fill(DEMO_EMAIL)
  await page.locator('#password').fill(DEMO_PASSWORD)
  await page.locator('button[type=submit]').click()
  await page.getByRole('button', { name: 'Settings' }).waitFor({ timeout: 20000 })
  await settle(page)
}

/** Closes the welcome tour if this account happens to be a new one. */
async function closeTour(page) {
  const skip = page.getByRole('button', { name: /^(Skip|Get started)$/ })
  if (await skip.isVisible().catch(() => false)) await skip.click()
}

/** Rings the things a slide is talking about. */
async function highlight(page, ...locators) {
  for (const locator of locators) {
    await locator.first().evaluate((el) => {
      el.style.outline = '3px solid #8b5cf6'
      el.style.outlineOffset = '3px'
      el.style.boxShadow = '0 0 0 9px rgba(139, 92, 246, 0.22)'
      el.style.position = el.style.position || 'relative'
      el.style.zIndex = '30'
    })
  }
}

/** The small "< Reports" link above a page title would show as a cut-off sliver in the crop. */
async function hideBackLink(page) {
  await page.locator('main a[href="/reports"]').first().evaluate((el) => (el.style.display = 'none'))
}

async function box(locator) {
  const b = await locator.first().boundingBox()
  if (!b) throw new Error('Could not find an element to crop to')
  return b
}

/** Full width, from just above `from` to just below `to`. `top` and `bottom` are the margins. */
async function cropBetween(from, to, { top = PAD, bottom = PAD } = {}) {
  const a = await box(from)
  const b = await box(to)
  const y = Math.max(0, a.y - top)
  return { x: 0, y, width: VIEWPORT.width, height: b.y + b.height + bottom - y }
}

const shots = {
  // Add event is the thing to tap; a few rows below it show what a logged day looks like.
  async log(page) {
    await page.goto(APP_URL)
    await settle(page)
    await highlight(page, page.getByRole('button', { name: /Add event/ }))
    return cropBetween(page.getByRole('heading', { name: 'Today' }), page.getByText('Getting ready').first(), { bottom: 24 })
  },

  // The dialog after tapping Log with AI: where to type, and the button that reviews the result.
  async ai(page) {
    await page.goto(APP_URL)
    await settle(page)
    await page.getByRole('button', { name: /Log with AI/ }).click()
    const textarea = page.locator('textarea').first()
    await textarea.fill('Studied for two hours this morning, then went to the gym for an hour. Cooked dinner at 6.')
    await page.waitForTimeout(400)
    await highlight(page, textarea, page.getByRole('button', { name: /Review events/ }))
    const d = await box(page.getByRole('dialog'))
    const y = Math.max(0, d.y - 24)
    return { x: 0, y, width: VIEWPORT.width, height: d.height + 48 }
  },

  async goals(page) {
    await page.goto(`${APP_URL}/reports/goals`)
    await settle(page)
    await hideBackLink(page)
    await highlight(
      page,
      page.getByRole('button', { name: /New goal/ }),
      page.locator('a[href^="/reports/goals/"]', { hasText: 'Fitness' }),
    )
    return cropBetween(page.getByRole('heading', { name: 'Goals' }), page.locator('a[href^="/reports/goals/"]', { hasText: 'Spiritual' }), { bottom: 8 })
  },

  // Streaks, the heatmap and the weekly total, with nothing ringed: the whole page is the point.
  // The bar chart is left out so the picture ends cleanly on the weekly total.
  async stats(page) {
    await page.goto(`${APP_URL}/reports/events`)
    await settle(page)
    const link = EVENT_NAME
      ? page.locator(`a[href="/reports/events/${encodeURIComponent(EVENT_NAME.trim().toLowerCase())}"]`)
      : page.locator('a[href^="/reports/events/"]').first()
    await link.click()
    await settle(page)
    await page.locator('div.h-40.items-end').evaluate((el) => {
      el.style.display = 'none'
      if (el.nextElementSibling) el.nextElementSibling.style.display = 'none'
    })
    const week = page.getByText('This week').locator('xpath=ancestor::div[contains(@class,"rounded-lg")][1]')
    return cropBetween(page.getByRole('link', { name: /All events/ }), week, { top: 30, bottom: 16 })
  },

  // The month, trimmed to the weeks that have happened, so the filled-in days are what you see.
  async mood(page) {
    await page.goto(`${APP_URL}/reports/mood`)
    await settle(page)
    await hideBackLink(page)
    await page.evaluate(() => {
      const today = new Date()
      const endOfWeek = new Date(today.getFullYear(), today.getMonth(), today.getDate() + (6 - today.getDay()))
      const key = (d) =>
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      const last = key(endOfWeek)
      for (const a of document.querySelectorAll('a[href^="/history?date="]')) {
        if (a.getAttribute('href').split('=')[1] > last) a.style.display = 'none'
      }
    })
    const grid = page.locator('div.grid.grid-cols-7')
    await highlight(page, grid)
    const summary = page.locator('div.rounded-lg.border.p-4', { hasText: 'rated' })
    return cropBetween(page.getByRole('heading', { name: 'Mood Calendar' }), summary)
  },
}

const browser = await chromium.launch()
try {
  for (const scheme of ['light', 'dark']) {
    const context = await browser.newContext({
      viewport: VIEWPORT,
      deviceScaleFactor: 2,
      colorScheme: scheme,
      isMobile: true,
    })
    await context.addInitScript((value) => localStorage.setItem('timefulness-theme', value), scheme)
    const page = await context.newPage()
    await signIn(page)
    await closeTour(page)
    for (const [name, shoot] of Object.entries(shots)) {
      const clip = await shoot(page)
      await page.waitForTimeout(300)
      const file = path.join(outDir, `${name}-${scheme}.png`)
      await page.screenshot({ path: file, clip })
      console.log('saved', path.relative(process.cwd(), file))
    }
    await context.close()
  }
} finally {
  await browser.close()
}
