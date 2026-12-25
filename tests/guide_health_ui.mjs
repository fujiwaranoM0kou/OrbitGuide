// Uses the isolated test Vite page supplied by tests/vault-ui.mjs.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'

export async function verifyGuideHealth(page) {
  const work = JSON.parse(
    execFileSync(
      process.platform === 'win32' ? '.venv/Scripts/python.exe' : 'python3',
      [
        '-B',
        '-X',
        'utf8',
        '-c',
        'from backend.guide_agent import catalog; import json; print(json.dumps(catalog()["bv-BV1154y1s7JL"]))',
      ],
      { encoding: 'utf8' },
    ),
  )
  await page.evaluate((work) => {
    const original = window.pywebview.api.rpc
    const health = {
      warnings: [],
      busy: false,
      enabled: false,
      batch: 10,
      total: 1,
      checked: 0,
      earliest: 0,
      next: 0,
      run: {},
    }
    const row = { ...work, route: 'new-light', state: 'auto', issues: [], steps: {}, possible: {}, tags: [] }
    window.pywebview.api.rpc = async (action, data) => {
      if (action === 'discovery' && data.action === 'state') return { settings: {}, tasks: [] }
      if (action === 'weekly' && data.action === 'state')
        return { rows: [row], run: {}, history: [], gaps: {} }
      if (action === 'guide-health') {
        if (data.action === 'schedule') health.enabled = data.enabled
        if (data.action === 'run') {
          health.checked = 1
          health.warnings = [
            {
              ...row,
              routes: ['新曙光'],
              kind: 'restricted',
              reason: 'HTTP 403 · 原站限制访问，无法确认页面状态。',
              checked: 1700000010,
            },
          ]
        }
        return { ...health }
      }
      if (action === 'weekly' && data.action === 'review') window.operations.push('review')
      return original(action, data)
    }
  }, work)
  await page.keyboard.press('Escape')
  await page.locator('nav').getByText('攻略更新').first().click()
  const panel = page.locator('.guideHealth')
  await panel.getByText('开启每周检查').click()
  await panel.getByText('关闭每周检查').waitFor()
  await panel.getByText('检查下一批').click()
  await panel.getByText(/1 条警示/).click()
  await panel.locator('article').getByText('访问受限').waitFor()
  await panel.getByLabel('检查警示类型').selectOption('missing')
  assert.equal(await panel.locator('article').count(), 0)
  await panel.getByLabel('检查警示类型').selectOption('restricted')
  assert.equal(await panel.locator('article').count(), 1)
  assert.equal(await page.locator('main').evaluate((el) => el.scrollWidth > el.clientWidth + 1), false)
  await panel.getByText('定位到已入库关联').click()
  await page.locator('.wkRow strong').getByText(work.title).waitFor()
  assert.equal(await page.locator('.wkBar input').inputValue(), work.title)
  assert.deepEqual(await page.evaluate(() => window.operations), [])
  console.error('Guide health UI passed. No review actions.')
}
