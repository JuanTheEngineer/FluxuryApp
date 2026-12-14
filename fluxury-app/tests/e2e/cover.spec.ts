import { test, expect } from '@playwright/test'
import { deflateSync } from 'node:zlib'

/* Song cover: tap it to pick a photo; ⋯ → "Use the beat's picture" removes it. (Demo mode.) */

// A real 64×48 PNG (a solid colour), so the browser decodes and shrinks it like a phone photo.
function solidPng(w: number, h: number): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
  })
  const crc = (b: Buffer) => {
    let c = 0xffffffff
    for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    const td = Buffer.concat([Buffer.from(type), data])
    const c = Buffer.alloc(4)
    c.writeUInt32BE(crc(td))
    return Buffer.concat([len, td, c])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr.set([8, 2, 0, 0, 0], 8) // 8-bit RGB
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, () => [139, 92, 246]).flat())])
  const raw = Buffer.concat(Array.from({ length: h }, () => row))
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}
const PNG = solidPng(64, 48)

test('Song cover: add your own, see it on the list, go back to the beat picture', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  await page.goto('/sessions')
  await page.locator('[data-testid="session-card"]').first().click()
  const cover = page.getByTestId('song-cover').first()
  await expect(cover).toBeVisible({ timeout: 10_000 })

  // Start from "no own cover" (demo sessions come with one).
  if ((await cover.getAttribute('data-source')) === 'own') {
    await page.getByTestId('session-menu').click()
    await page.getByTestId('remove-cover').click()
  }
  await expect(cover).not.toHaveAttribute('data-source', 'own')
  await expect(page.getByTestId('cover-badge')).toBeVisible() // the camera says "you can change this"
  await expect(cover).toHaveAttribute('aria-label', 'Add a song cover')

  // Tap the cover and pick a photo.
  const chooser = page.waitForEvent('filechooser')
  await cover.click()
  await (await chooser).setFiles({ name: 'photo.png', mimeType: 'image/png', buffer: PNG })
  await expect(page.getByTestId('pin-toast')).toContainText('Cover changed.')
  await expect(cover).toHaveAttribute('data-source', 'own')
  await expect(page.getByTestId('cover-badge')).toHaveCount(0)
  await expect(cover.locator('img')).toHaveAttribute('src', /^data:image\/jpeg/) // shrunk to a JPEG
  await page.screenshot({ path: test.info().outputPath('cover-editor.png') })

  // A file that isn't a picture is refused in plain words.
  const chooser2 = page.waitForEvent('filechooser')
  await cover.click()
  await (await chooser2).setFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') })
  await expect(page.getByTestId('pin-toast')).toContainText('isn’t a picture')

  // The list shows it too.
  await page.getByText('← Back to Sessions').click()
  const firstCard = page.locator('[data-testid="session-card"]').first()
  await expect(firstCard.getByTestId('song-cover')).toHaveAttribute('data-source', 'own')
  await page.screenshot({ path: test.info().outputPath('cover-list.png') })

  // Back to the beat's picture.
  await firstCard.click()
  await page.getByTestId('session-menu').click()
  await page.getByTestId('remove-cover').click()
  await expect(page.getByTestId('pin-toast')).toContainText('beat’s picture')
  await expect(page.getByTestId('song-cover').first()).not.toHaveAttribute('data-source', 'own')
})
