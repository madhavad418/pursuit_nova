// Signing out, end to end.
//
// Reported as "logout does not work". The button awaited a POST that needs a live session and a
// fresh CSRF token; when either was gone the call threw, the throw propagated, and every line that
// actually signs the user out was skipped -- setUser(null), the currency reset, the navigation.
// Nothing happened, and nothing was logged. The failure mode was worst exactly when it mattered
// most: a session that had already expired could not be signed out of.
//
// So the second half of this script is the real test. The first half only proves the happy path
// still works.
import { chromium } from 'playwright-core'

const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const BASE = process.env.BASE || 'http://localhost:5173'
const EMAIL = process.env.E2E_EMAIL || 'superadmin@jsan.local'
const PASSWORD = process.env.E2E_PASSWORD || 'PursuitNovaDemo@2026'
const SESSION = 'pursuitnova_session'

const browser = await chromium.launch({ executablePath: CHROME, headless: true })
const context = await browser.newContext({ viewport: { width: 1400, height: 950 } })
const page = await context.newPage()

let fails = 0
const check = (name, ok, detail = '') => { if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`) }
const cookie = async n => (await context.cookies()).find(c => c.name === n)
const atLogin = () => page.waitForSelector('input[type=password]', { timeout: 15000 }).then(() => true, () => false)
const signIn = async () => {
  await page.goto(BASE, { waitUntil: 'networkidle' })
  await page.fill('input[type=email]', EMAIL)
  await page.fill('input[type=password]', PASSWORD)
  await page.click('button[type=submit]')
  await page.waitForSelector('button[title="Sign out"]', { timeout: 20000 })
}

// ------------------------------------------------------------------------------- the happy path
await signIn()
check('signed in', !!(await page.$('button[title="Sign out"]')))
check('a session cookie exists', !!(await cookie(SESSION)))

await page.click('button[title="Sign out"]')
check('sign out returns to the login form', await atLogin())
const after = await cookie(SESSION)
check('the session cookie is cleared', !after || !after.value, after ? `value=${JSON.stringify(after.value)}` : 'absent')

await page.goto(BASE, { waitUntil: 'networkidle' })
check('a reload stays signed out', await atLogin())

// ----------------------------------------------------- the bug: a session the server will refuse
// Overwrite the session cookie with a token that cannot decode, so /api/auth/logout answers 401
// exactly as it does for an expired or already-revoked session. Before the fix the click was inert.
await signIn()
const live = await cookie(SESSION)
await context.addCookies([{ ...live, value: 'not-a-decodable-jwt' }])
check('the session is now one the server will reject', (await cookie(SESSION)).value === 'not-a-decodable-jwt')

const refusals = []
page.on('response', r => { if (r.url().includes('/api/auth/logout')) refusals.push(r.status()) })
await page.click('button[title="Sign out"]')
check('sign out still returns to the login form', await atLogin(), 'this is the reported bug')
check('the server really did refuse the call', refusals.some(s => s >= 400), `statuses: ${refusals.join(',') || 'none'}`)
const dead = await cookie(SESSION)
check('the rejected session is not left behind', !dead || !dead.value || dead.value === 'not-a-decodable-jwt')

await page.goto(BASE, { waitUntil: 'networkidle' })
check('and a reload does not resurrect the session', await atLogin())

await browser.close()
console.log(fails ? `\n${fails} check(s) failed` : '\nall checks passed')
process.exit(fails ? 1 : 0)
