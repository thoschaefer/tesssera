import { readFile } from 'node:fs/promises'
import { test, expect } from '@playwright/test'
import { splitSecret } from './helpers'

test.describe('PDF Download', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('./tool.html')
  })

  test('Download All PDFs triggers a download', async ({ page }) => {
    await splitSecret(page, 'pdf export test', { totalShares: 3, threshold: 2 })

    const downloadPromise = page.waitForEvent('download')
    await page.click('button:has-text("Download All PDFs")')
    const download = await downloadPromise

    expect(download.suggestedFilename()).toMatch(/\.pdf$/)
  })

  test('PDF filename leaves out the description when provided', async ({ page }) => {
    await splitSecret(page, 'labeled pdf test', {
      totalShares: 3,
      threshold: 2,
      description: 'My Wallet',
    })

    const downloadPromise = page.waitForEvent('download')
    await page.click('button:has-text("Download All PDFs")')
    const download = await downloadPromise

    expect(download.suggestedFilename()).toMatch(/^tesssera-share-\d-of-3\.pdf$/)
  })

  test('PDF filename uses "share" when no description', async ({ page }) => {
    await splitSecret(page, 'no label pdf test', { totalShares: 3, threshold: 2 })

    const downloadPromise = page.waitForEvent('download')
    await page.click('button:has-text("Download All PDFs")')
    const download = await downloadPromise

    expect(download.suggestedFilename().toLowerCase()).toContain('share')
  })

  test('PDF language Deutsch prints the page text in German', async ({ page }) => {
    await splitSecret(page, 'german pdf test', { totalShares: 3, threshold: 2 })

    await page.selectOption('#pdfLanguage', 'de')
    const downloadPromise = page.waitForEvent('download')
    await page.click('button:has-text("Download All PDFs")')
    const download = await downloadPromise

    const pdf = (await readFile(await download.path())).toString('latin1')
    expect(pdf).toMatch(/\(Teil \d von 3\) Tj/)
    expect(pdf).toContain('(Zur Wiederherstellung sind 2 Teile n\\366tig) Tj')
    expect(pdf).not.toContain('Requires 2 shares')
  })
})
