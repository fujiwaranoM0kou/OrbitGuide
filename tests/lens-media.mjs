// Native OCR on a disposable recording of our own public app UI.
// The recording is a transport test, not evidence of any game's objectives.
import { preview } from 'vite'
import { chromium } from 'playwright-core'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { existsSync } from 'node:fs'
const site = await preview({ preview: { host: '127.0.0.1', open: false, port: 0 }, logLevel: 'error' })
const base = site.resolvedUrls.local[0]
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const errors = []
const localOnly = async (page) => {
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/*', (route) =>
    route.request().url().startsWith(base) || /^(data|blob):/.test(route.request().url())
      ? route.continue()
      : route.abort(),
  )
  page.setDefaultTimeout(12000)
  await page.goto(base)
  await page.locator('.hero').waitFor()
}
const rpc = (action, detail) => {
  if (action !== 'local-ocr') return null
  const text = execFileSync(
    '.venv/Scripts/python.exe',
    [
      '-X',
      'utf8',
      '-B',
      '-c',
      'from backend import local_ocr as o;import sys,json;d=json.load(sys.stdin);print(json.dumps(o.status() if d["op"]=="status" else o.recognize(d["image"],d["language"])))',
    ],
    { input: JSON.stringify(detail), encoding: 'utf8', timeout: 24000 },
  )
  return JSON.parse(text)
}
try {
  const source = await browser.newPage({
    viewport: { width: 1366, height: 850 },
    recordVideo: { dir: 'build/lens-video', size: { width: 1366, height: 850 } },
  })
  const shot = source.video()
  await localOnly(source)
  await source.locator('.dayStrip').click()
  await source.locator('.jrHero').waitFor()
  await source.waitForTimeout(2150)
  await source.close()
  const videoPath = await shot.path()
  assert(existsSync(videoPath))
  const page = await browser.newPage({ viewport: { width: 1366, height: 850 } })
  await localOnly(page)
  await page.locator('nav button').filter({ hasText: '目标识别' }).click()
  await page.locator('.lensEmpty .primary').click()
  await page
    .locator('.lensEmpty')
    .getByText(/请用 Windows/)
    .waitFor()
  await page.exposeFunction('localBridge', rpc)
  await page.evaluate(() => {
    window.pywebview = { api: { rpc: window.localBridge } }
  })
  await page.locator('.lensMedia .link').click()
  await page.locator('.lensEmpty .primary').click()
  await page.locator('.lensEmpty.selectable').waitFor()
  const choose = page.locator('.lensMedia input[type=file]')
  await choose.setInputFiles(resolve('docs/agenda.png'))
  await page.locator('.lensStage img').waitFor()
  const rect = await page.locator('.lensBrush').boundingBox()
  await page.mouse.move(rect.x + rect.width * 0.17, rect.y + rect.height * 0.49)
  await page.mouse.down()
  await page.mouse.move(rect.x + rect.width * 0.68, rect.y + rect.height * 0.82)
  await page.mouse.up()
  await page.locator('.lensMedia .primary').click()
  await page.waitForFunction(() => document.querySelector('#lensText').value.length > 2)
  assert.match((await page.locator('#lensText').inputValue()).replace(/\s+/g, ''), /守护者|诞生/)
  await choose.setInputFiles(videoPath)
  await page
    .locator('.lensTime input')
    .waitFor()
    .catch(async (err) => {
      console.log(await page.locator('.lensMedia').innerText())
      throw err
    })
  await page.getByLabel('取帧间隔').selectOption('1')
  await page.getByText('从此处分析最多 12 帧').click()
  await page.getByRole('status').filter({ hasText: '已读取' }).waitFor({ timeout: 35000 })
  const rows = page.locator('.lensFrames button')
  assert((await rows.count()) >= 2)
  const finalTime = await page.locator('video').evaluate((v) => v.currentTime)
  assert(finalTime >= 1)
  await rows.first().click()
  await page.waitForFunction(() => document.querySelector('video').currentTime === 0)
  await page.locator('.lensMedia .link').click()
  assert.equal(await page.locator('.lensStage').count(), 0)
  await page.waitForFunction(() => !document.querySelector('#lensText').value)
  assert.deepEqual(errors, [])
  console.log(
    'Local screenshot crop, Windows OCR, recorded WebM multi-frame analysis, timeline seek and clear OK.',
    finalTime,
  )
  await shot.delete()
} finally {
  await browser.close()
  await site.httpServer.close()
}
