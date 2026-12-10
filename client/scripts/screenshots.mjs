// Takes the screenshots used by the welcome tour (src/components/WelcomeTour.tsx) from a demo
// account that has plenty of data, in light and dark mode, at phone size.
//
//   npm run screenshots
//
// Reads APP_URL, DEMO_EMAIL and DEMO_PASSWORD from the environment or from the project's .env file
// (which git ignores). You can also pass them inline: DEMO_EMAIL=... DEMO_PASSWORD=... npm run screenshots
//
// Needs the app to be running (npm run dev) or deployed, and a one-time `npx playwright install chromium`.
// Optional: EVENT_NAME=Gym picks which event page is shown (default: the first one listed).
// Nothing is changed in the account: the AI dialog is opened and typed into, but never submitted.
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

const { APP_URL = 'http://localhost:5173', DEMO_EMAIL, DEMO_PASSWORD, EVENT_NAME } = process.env
if (!DEMO_EMAIL || !DEMO_PASSWORD) {
  console.error('Set DEMO_EMAIL and DEMO_PASSWORD (a demo account with data).')
  process.exit(1)
}

const outDir = path.resolve(import.meta.dirname, '../public/onboarding')
fs.mkdirSync(outDir, { recursive: true })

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

const shots = {
  async log(page) {
    await page.goto(APP_URL)
    await settle(page)
  },
  async ai(page) {
    await page.goto(APP_URL)
    await settle(page)
    await page.getByRole('button', { name: /Log with AI/ }).click()
    await page.locator('textarea').first().fill('Studied for two hours this morning, then went to the gym for an hour. Cooked dinner at 6.')
    await page.waitForTimeout(400)
  },
  async goals(page) {
    await page.goto(`${APP_URL}/reports/goals`)
    await settle(page)
  },
  async stats(page) {
    await page.goto(`${APP_URL}/reports/events`)
    await settle(page)
    const link = EVENT_NAME
      ? page.locator(`a[href="/reports/events/${encodeURIComponent(EVENT_NAME.trim().toLowerCase())}"]`)
      : page.locator('a[href^="/reports/events/"]').first()
    await link.click()
    await settle(page)
  },
  async mood(page) {
    await page.goto(`${APP_URL}/reports/mood`)
    await settle(page)
  },
}

const browser = await chromium.launch()
try {
  for (const scheme of ['light', 'dark']) {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      colorScheme: scheme,
      isMobile: true,
    })
    await context.addInitScript((value) => localStorage.setItem('timefulness-theme', value), scheme)
    const page = await context.newPage()
    await signIn(page)
    await closeTour(page)
    for (const [name, shoot] of Object.entries(shots)) {
      await shoot(page)
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.waitForTimeout(300)
      const file = path.join(outDir, `${name}-${scheme}.png`)
      await page.screenshot({ path: file })
      console.log('saved', path.relative(process.cwd(), file))
    }
    await context.close()
  }
} finally {
  await browser.close()
}
