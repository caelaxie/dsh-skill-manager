import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { Preferences } from '../src/preferences.ts'

function store(t: TestContext) {
  const directory = mkdtempSync(join(tmpdir(), 'dsh-skill-prefs-'))
  const connections: Preferences[] = []
  t.after(() => {
    for (const prefs of connections) prefs.close()
    rmSync(directory, { recursive: true, force: true })
  })
  return () => {
    const prefs = new Preferences(directory)
    connections.push(prefs)
    return prefs
  }
}

test('existing sessions retain empty and nonempty snapshots when defaults change', t => {
  const open = store(t)
  const prefs = open()
  prefs.initialize('a')
  prefs.set('html', false)
  prefs.initialize('b')
  assert.deepEqual(prefs.disabled('b'), new Set(['html']))
  prefs.set('html', true)
  prefs.set('deslop', false)
  const next = open()
  next.initialize('a')
  next.initialize('b')
  assert.deepEqual(next.disabled('a'), new Set())
  assert.deepEqual(next.disabled('b'), new Set(['html']))
  next.initialize('c')
  assert.deepEqual(next.disabled('c'), new Set(['deslop']))
})

test('overrides are local to the session and survive reinitialization', t => {
  const open = store(t)
  const prefs = open()
  prefs.set('control-ui', false)
  prefs.initialize('defaults')
  prefs.initialize('../another/session')
  prefs.set('control-ui', true, 'defaults')
  prefs.set('html', false, '../another/session')
  prefs.set('html', false, '../another/session')
  const next = open()
  assert.deepEqual(next.disabled('defaults'), new Set())
  assert.deepEqual(next.disabled('../another/session'), new Set(['control-ui', 'html']))
  assert.deepEqual(next.disabled(), new Set(['control-ui']))
  assert.throws(() => prefs.set('', true, 'defaults'), RangeError)
})

test('two hosts can update independent skills in the same session', t => {
  const open = store(t)
  const a = open()
  const b = open()
  a.initialize('shared')
  b.initialize('shared')
  a.set('html', false, 'shared')
  b.set('control-cli', false, 'shared')
  assert.deepEqual(a.disabled('shared'), new Set(['html', 'control-cli']))
  a.set('control-cli', true, 'shared')
  assert.deepEqual(b.disabled('shared'), new Set(['html']))
})

test('a corrupt store fails to open and remains untouched', t => {
  const directory = mkdtempSync(join(tmpdir(), 'dsh-corrupt-prefs-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  new Preferences(directory).close()
  const path = join(directory, readdirSync(directory)[0])
  const corrupt = 'corrupt preferences'.repeat(10)
  writeFileSync(path, corrupt)
  assert.throws(() => new Preferences(directory))
  assert.equal(readFileSync(path, 'utf8'), corrupt)
})

test('reading or editing an older conversation never copies later defaults', t => {
  const prefs = store(t)()
  prefs.set('html', false)
  assert.deepEqual(prefs.disabled('old'), new Set())
  prefs.set('control-cli', false, 'old')
  assert.deepEqual(prefs.disabled('old'), new Set(['control-cli']))
  assert.deepEqual(prefs.disabled(), new Set(['html']))
})
