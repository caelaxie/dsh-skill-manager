import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { chromium } from 'playwright-core'

function start(env, cwd) {
  const child = spawn('dsh', ['web', '--host', '127.0.0.1', '--port', '0', '--no-open'], { env, cwd })
  const ready = new Promise((accept, reject) => {
    const timer = setTimeout(() => reject(Error('Timed out starting DSH')), 30000)
    const inspect = chunk => {
      const address = String(chunk).match(/http:\/\/127\.0\.0\.1:\d+\S*/)?.[0]
      if (address) {
        clearTimeout(timer)
        accept(address)
      }
    }
    child.stdout.on('data', inspect)
    child.stderr.on('data', inspect)
    child.once('error', reject)
    child.once('exit', code => {
      clearTimeout(timer)
      reject(Error('DSH stopped with code ' + code))
    })
  })
  return { child, ready }
}

test('packaged plugin enforces session-only changes and new-session defaults in DSH', async t => {
  const cwd = mkdtempSync(join(tmpdir(), 'dsh-skills-test-'))
  const home = join(cwd, 'dsh')
  const env = { PATH: process.env.PATH, HOME: cwd, DSH_HOME: home, NO_COLOR: '1', LANG: 'en_US.UTF-8' }
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const { name, version } = JSON.parse(readFileSync('package.json', 'utf8'))
  const basename = name.replace(/^@/, '').replace('/', '-')
  const archive = resolve(`dist/${basename}-${version}.tgz`)
  if (process.env.DSH_ALLOW_INCOMPATIBLE === '1') {
    const runtime = execFileSync('dsh', ['--version'], { cwd, env, encoding: 'utf8', timeout: 15000 }).trim()
    execFileSync('dsh', [
      'plugin', '--profile', 'web', 'allow-version', `${name}@${version}`, '--dsh-version', runtime, '--accept-risk',
    ], { cwd, env, timeout: 30000 })
  }
  execFileSync('dsh', ['plugin', '--profile', 'web', 'add', '--offline', archive], { cwd, env, timeout: 60000 })
  const profile = join(home, 'profiles', 'web')
  const fixture = join(profile, 'node_modules', 'dsh-fixture')
  mkdirSync(fixture, { recursive: true })
  copyFileSync(new URL('./fixture.mjs', import.meta.url), join(fixture, 'index.mjs'))
  writeFileSync(join(fixture, 'package.json'), JSON.stringify({
    name: 'dsh-fixture', version: '0.1.0', type: 'module', main: 'index.mjs',
    peerDependencies: { '@deepseek-ai/dsh-llm': '*' },
  }))
  writeFileSync(join(profile, 'cordis.patch.yml'), `
- insert:
    - id: dsh-fixture
      name: dsh-fixture
    - id: client-ui-stats
      name: '@deepseek-ai/dsh-experimental-client-ui-stats'
- id: ui-settings-general
  name: '@deepseek-ai/dsh-client-ui-settings-general'
  config:
    welcomeNoticeVersion: 2026-09-28.1
- id: agent-default-model
  name: '@deepseek-ai/dsh-agent-default-model'
  config:
    provider: fixture
    model: offline-test
`)
  const dir = join(home, 'skills', 'check-skill')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'SKILL.md'), '---\nname: check-skill\ndescription: Test skill availability\n---\nOffline skill.')
  const { child, ready } = start(env, cwd)
  let browser
  try {
    const url = await ready
    browser = await chromium.launch({ channel: 'chrome' })
    const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1360, height: 840 } })
    page.setDefaultTimeout(10000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    const button = name => page.getByRole('button', { name, exact: true }).first()
    await page.goto(url)
    const call = (endpoint, request) => page.evaluate(async ([method, request]) => {
      const response = await fetch('/api/' + method, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'client-request', method, rpcId: crypto.randomUUID(), payload: { args: { request } } }),
      })
      const { result } = await response.json()
      if (!result.ok) throw Error(result.error.message)
      return result.value
    }, [endpoint, request])

    const project = join(cwd, 'test-workspace')
    mkdirSync(project)
    await call('workspace/create', { path: project })
    await page.reload()
    await page.getByText('offline-test', { exact: true }).first().waitFor()
    await page.locator('[contenteditable=true],textarea').first().fill('/check-skill sample')
    await button('Send message').click()
    await page.getByText('Offline test response', { exact: true }).first().waitFor()
    await page.getByText('Skills', { exact: true }).first().click()
    const panel = page.locator('.dsh-skill-manager[data-scope=session]')
    await panel.locator('.sm-history[data-loaded=true]').first().waitFor()
    assert.match(await page.locator('body').innerText(), /Trajectory\s+Statistics\s+Skills\s+Session skills/)
    await panel.getByRole('button', { name: /^Loaded/ }).click()
    assert.equal(await panel.getByRole('switch').count(), 1)
    assert.match(await panel.innerText(), /check-skill/)
    const toggle = panel.getByRole('switch', { name: /check-skill/ })
    await toggle.click()
    await panel.locator('.sm-feedback').waitFor()
    assert.equal(await toggle.getAttribute('aria-checked'), 'false')
    assert.equal(await panel.locator('.sm-history[data-loaded=true]').count(), 1)
    await panel.getByRole('button', { name: 'Undo' }).click()
    await panel.locator('[role=switch][aria-checked=true]').waitFor()
    await button('New session defaults').click()
    const defaults = page.locator('.dsh-skill-manager[data-scope=defaults]')
    const master = defaults.getByRole('switch', { name: /check-skill/ })
    assert.equal(await master.getAttribute('aria-checked'), 'true')
    await defaults.getByRole('searchbox').fill('check-skill')
    assert.equal(await defaults.getByRole('switch').count(), 1)
    await master.click()
    await defaults.locator('.sm-feedback').waitFor()
    assert.equal(await master.getAttribute('aria-checked'), 'false')
    await button('Done').click()

    const available = async sessionId => (await call('skills/list', { sessionId })).skills.some(s => s.name === 'check-skill')
    const { sessionId } = await call('session/create', {})
    assert.equal(await available(sessionId), false)
    const set = (enabled, target = {}) => call('skillManager/set', { ...target, name: 'check-skill', available: enabled })
    await set(true)
    assert.equal(await available(sessionId), false)
    const other = await call('session/create', {})
    assert.equal(await available(other.sessionId), true)
    await set(true, { sessionId })
    assert.equal(await available(sessionId), true)
    await set(false, { sessionId })
    assert.equal(await available(sessionId), false)
    assert.equal(await available(other.sessionId), true)
    assert.deepEqual(errors, [])
  } finally {
    await browser?.close()
    if (child.exitCode === null && child.signalCode === null) {
      const exit = once(child, 'exit')
      child.kill('SIGTERM')
      await exit
    }
  }
})
