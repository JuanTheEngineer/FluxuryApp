import { test, expect } from '@playwright/test'

/* Change password in the app (demo mode: any current password works except "wrong-password"). */

test('Account: change password with live rules, a clear error, and log out to the sign-in page', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  await page.goto('/sessions')
  await page.getByTestId('account-link').click()
  await expect(page).toHaveURL(/\/account$/)
  await expect(page.getByTestId('account-username')).not.toBeEmpty()

  const submit = page.getByTestId('change-password')
  const rules = page.getByTestId('password-rules').locator('li')
  await expect(submit).toBeDisabled()

  // Rules tick off as you type.
  await page.getByTestId('current-password').fill('old-password-1')
  await page.getByTestId('new-password').fill('abc')
  await expect(rules.filter({ hasText: 'At least 8 characters' })).toContainText('(missing)')
  await expect(rules.filter({ hasText: 'A lowercase letter' })).toContainText('(done)')
  await page.getByTestId('new-password').fill('newbeats2026')
  for (const r of await rules.all()) await expect(r).toContainText('(done)')

  // The two new passwords must match.
  await page.getByTestId('confirm-password').fill('newbeats2025')
  await expect(page.getByTestId('mismatch')).toBeVisible()
  await expect(submit).toBeDisabled()
  await page.getByTestId('confirm-password').fill('newbeats2026')
  await expect(page.getByTestId('mismatch')).toHaveCount(0)

  // Show passwords
  await expect(page.getByTestId('new-password')).toHaveAttribute('type', 'password')
  await page.getByTestId('show-passwords').check()
  await expect(page.getByTestId('new-password')).toHaveAttribute('type', 'text')

  // A wrong current password says so, in plain words.
  await page.getByTestId('current-password').fill('wrong-password')
  await submit.click()
  await expect(page.getByTestId('password-error')).toHaveText('Your current password is wrong.')

  // The right one works; the fields clear and the passwords hide again.
  await page.getByTestId('current-password').fill('old-password-1')
  await expect(page.getByTestId('password-error')).toHaveCount(0)
  await submit.click()
  await expect(page.getByTestId('password-changed')).toBeVisible()
  await expect(page.getByTestId('new-password')).toHaveValue('')
  await expect(page.getByTestId('new-password')).toHaveAttribute('type', 'password')
  await page.screenshot({ path: test.info().outputPath('account.png') })

  // Log out takes you to the sign-in page (it used to leave you on the page).
  await page.getByTestId('logout').click()
  await expect(page).toHaveURL(/\/login/)
})
