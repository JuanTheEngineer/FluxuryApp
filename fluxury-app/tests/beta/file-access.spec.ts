import { test, expect } from '@playwright/test'

/**
 * Who may get a link to a session's files, checked against the real API.
 * (The lyrics round trip through real S3 is covered by save-reload.spec.ts.)
 *
 * The cross-user check needs a session owned by someone else. The public list
 * shows every session with its owner, so the test picks one that is not the
 * test account's. If the beta holds only the test account's sessions, that one
 * check is skipped, not passed.
 */

const USERNAME = process.env.FLUXURY_BETA_TEST_USERNAME
const PASSWORD = process.env.FLUXURY_BETA_TEST_PASSWORD
const API_URL = (
  process.env.FLUXURY_BETA_API_URL || 'https://pfqdeya4rf.execute-api.us-east-1.amazonaws.com/beta'
).replace(/\/$/, '')

test.skip(!USERNAME || !PASSWORD, 'Set FLUXURY_BETA_TEST_USERNAME and FLUXURY_BETA_TEST_PASSWORD')

const UNKNOWN_SESSION = '00000000-0000-4000-8000-000000000000'

async function signedIn(page: import('@playwright/test').Page): Promise<{ token: string; sub: string }> {
  await page.goto('/login')
  await page.getByPlaceholder('Enter username').fill(USERNAME!)
  await page.getByPlaceholder('Enter password').fill(PASSWORD!)
  await page.locator('form button[type="submit"]').click()
  await expect(page).toHaveURL(/\/sessions/, { timeout: 15_000 })
  const token = await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.endsWith('.idToken'))
    return key ? localStorage.getItem(key) : null
  })
  if (!token) throw new Error('No Cognito idToken in localStorage after login')
  const sub = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).sub as string
  return { token, sub }
}

test('file links: signed-in owner only, nothing for anyone else', async ({ page }) => {
  const { token, sub } = await signedIn(page)
  const auth = { Authorization: `Bearer ${token}` }
  const ask = (id: string, data: unknown, headers: Record<string, string> = auth) =>
    page.request.post(`${API_URL}/sessions/${id}/file-url`, { headers, data })

  // Not signed in: refused at the API door, no link.
  const anonymous = await ask(UNKNOWN_SESSION, { file: 'script', method: 'GET' }, {})
  expect([401, 403]).toContain(anonymous.status())

  // Signed in, but no such session.
  expect((await ask(UNKNOWN_SESSION, { file: 'script', method: 'GET' })).status()).toBe(404)

  // Malformed requests are refused before anything is looked up.
  expect((await ask('not a valid id', { file: 'script', method: 'GET' })).status()).toBe(400)
  expect((await ask(UNKNOWN_SESSION, { file: 'beats/b1/audio.wav', method: 'GET' })).status()).toBe(400)
  expect((await ask(UNKNOWN_SESSION, { file: 'script', method: 'PUT', size: 999_999_999 })).status()).toBe(400)

  // Someone else's session: 403 for both reading and writing, and no link in the answer.
  const listed = await page.request.get(`${API_URL}/public/sessions`)
  expect(listed.ok()).toBeTruthy()
  const others = ((await listed.json()) as { sessions: { id: string; userId?: string }[] }).sessions
    .filter((s) => s.userId && s.userId !== sub)
  test.skip(others.length === 0, 'No session owned by another user in the beta, so the cross-user refusal was not checked')
  for (const body of [{ file: 'script', method: 'GET' }, { file: 'artwork', method: 'GET' }, { file: 'script', method: 'PUT', size: 10 }]) {
    const res = await ask(others[0].id, body)
    expect(res.status(), JSON.stringify(body)).toBe(403)
    expect(await res.text()).not.toMatch(/X-Amz-Signature|amazonaws/)
  }
})
