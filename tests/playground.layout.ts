import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import express from 'express'
import { site } from '../apps/playground/site.ts'

// Exercise the built public bundle against a static server without a proof engine.
test('public editor layouts and overflow feedback', async (t) => {
  const root = 'apps/playground/dist'
  await mkdir(root + '/layout', { recursive: true })
  const server = express()
    .use(site(root + '/public'))
    .listen(0, '127.0.0.1')
  t.after(() => {
    server.close()
  })
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const browser = await chromium.launch({ channel: 'chrome' })
  t.after(() => browser.close())
  for (const [width, lang] of [
    [1280, 'tr'],
    [820, 'en'],
    [390, 'en'],
    [320, 'tr'],
  ] as const) {
    const page = await browser.newPage({ viewport: { width, height: 900 } })
    const errors: string[] = []
    page.on('pageerror', (err) => errors.push(err.message))
    await page.goto('http://127.0.0.1:' + address.port + '/?lang=' + lang)
    await page.locator('input[type=range]').waitFor({ timeout: 5000 })
    await page.evaluate(() => document.fonts.ready.then(() => true))
    await page.screenshot({ path: root + '/layout/' + width + '.png', fullPage: true })
    const overflows = () =>
      page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
    assert.equal(await overflows(), false, 'page overflow at ' + width)
    assert.equal(await page.locator('input[type=range]').inputValue(), '32767')
    await page.locator('.numberControl button').last().click()
    assert.match(await page.locator('output').innerText(), /65536 > 65535/)
    await page.locator('.links button').last().click()
    await page.reload()
    await page.locator('input[type=range]').waitFor()
    assert.equal(await page.locator('html').getAttribute('data-tema'), 'koyu')
    await page.locator('textarea').fill('fn inc(x:u8)->u8{x+1}')
    assert.equal(await page.locator('input[type=range]').inputValue(), '254')
    await page.locator('.contract button').first().click()
    assert.equal(await page.locator('textarea').getAttribute('aria-label'), 'src/lib.rt')
    await page.screenshot({ path: root + '/layout/dark-' + width + '.png', fullPage: true })
    assert.equal(await overflows(), false)
    await page.locator('.examples button').nth(1).click()
    assert.ok(await page.locator('textarea').isVisible())
    assert.equal(await overflows(), false)
    await page.locator('.proofLink').click()
    assert.equal(new URL(page.url()).pathname, '/proof')
    assert.equal(new URL(page.url()).searchParams.get('lang'), lang)
    const input = page.locator('#caseValue')
    await input.fill('9999')
    assert.deepEqual(
      await page.locator('.answer strong').allTextContents(),
      Array(2).fill(lang === 'tr' ? '99 kalan 99' : '99 remainder 99'),
    )
    await input.fill('10000')
    assert.equal(await page.locator('.answer').count(), 0)
    await input.fill('100')
    await page.locator('.fault input').check()
    assert.match(await page.locator('.liveCheck .codePanel pre').innerText(), /5242/)
    await page.screenshot({ path: root + '/layout/proofs-' + width + '.png', fullPage: true })
    assert.equal(await overflows(), false)
    for (const name of ['knots_len', 'get_low', 'get_high', 'divmod100']) {
      await page.locator('a[href="#proofs/' + name + '"]').click()
      await page.locator('a[aria-current="page"][href="#proofs/' + name + '"]').waitFor()
      assert.equal(await page.locator('.compare').count(), 1)
      await page.locator('.presets button').last().click()
      if (name === 'knots_len')
        assert.equal(
          await page.locator('.answer strong').first().innerText(),
          '18446744073709551615',
        )
      assert.equal(await overflows(), false)
    }
    await page.locator('.caseNav a').first().click()
    await page.locator('textarea').waitFor()
    assert.equal(new URL(page.url()).pathname, '/')
    await page.goBack()
    await page.locator('#caseValue').waitFor()
    await page.reload()
    await page.locator('#caseValue').waitFor()
    assert.equal(new URL(page.url()).pathname, '/proof')
    assert.equal(await page.locator('html').getAttribute('lang'), lang)
    const origin = new URL(page.url()).origin
    const direct = await page.goto(origin + '/proof/')
    assert.equal(direct?.status(), 200)
    assert.equal(direct?.headers()['cache-control'], 'no-store')
    await page.locator('#caseValue').waitFor()
    await page.goto(origin + '/?lang=en#proofs/get_low')
    await page.locator('a[aria-current="page"][href="#proofs/get_low"]').waitFor()
    assert.equal((await page.request.get(origin + '/proof/unknown')).status(), 404)
    assert.deepEqual(errors, [])
    await page.close()
  }
})
