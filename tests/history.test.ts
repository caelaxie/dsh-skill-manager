import assert from 'node:assert/strict'
import test from 'node:test'
import type { Context } from '@deepseek-ai/cordis'
import { discover } from '../src/catalog.ts'
import { namesFromObservation, type HistoryObservation } from '../src/history.ts'

function log(events: unknown[]) {
  const data = {
    async readEvents(from: number, to: number) { return events.slice(from, to) },
  }
  return (cursor = events.length - 1): HistoryObservation => ({ data, cursor, [Symbol.dispose]() {} })
}

function call(callId: string, name: string) {
  return { type: 'tool/call', data: { name: 'skill', callId, arguments: JSON.stringify({ name }) } }
}

function result(toolCallId: string, isError = false) {
  return { type: 'tool/result', data: { message: { toolCallId, isError } } }
}

test('counts confirmed slash injections and successful skill loads, excluding catalog entries, prose and failures', async () => {
  const observe = log([
    { type: 'user/message', data: { source: { kind: 'skill-catalog', entries: [{ name: 'available' }] } } },
    { type: 'user/message', data: { source: { kind: 'user' }, content: [{ type: 'text', text: '/missing' }] } },
    { type: 'user/message', data: { source: { kind: 'skill-invocation', form: 'instructions', name: 'control-cli' } } },
    call('a', 'control-ui'), call('b', 'failed'), call('c', 'unfinished'),
    result('b', true), result('a'), result('b'),
    { type: 'tool/ptc-dispatch', data: { name: 'skill', arguments: { name: 'html' }, isError: false } },
    { type: 'tool/ptc-dispatch', data: { name: 'skill', arguments: { name: 'bad' }, isError: true } },
    { type: 'tool/ptc-dispatch', data: { name: 'read', arguments: { name: 'other' }, isError: false } },
    { type: 'tool/call', data: { name: 'skill', arguments: '{', callId: 'd' } },
    result('d'),
    { type: 'turn/end' },
    call('c', 'html'), result('c'),
  ])
  assert.deepEqual(await namesFromObservation(observe()), new Set(['control-cli', 'control-ui', 'html']))
})

test('a load appears on success and stays in history after catalog changes, without leaking across observations', async () => {
  const events = [call('1', 'deslop'), result('1'), { type: 'user/message', data: { source: { kind: 'skill-catalog', entries: [], update: true } } }]
  const observe = log(events)
  assert.deepEqual(await namesFromObservation(observe(0)), new Set())
  const loaded = await namesFromObservation(observe(1))
  assert.deepEqual(loaded, new Set(['deslop']))
  loaded.clear()
  assert.deepEqual(await namesFromObservation(observe()), new Set(['deslop']))
  assert.deepEqual(await namesFromObservation(observe(0)), new Set())
  assert.deepEqual(await namesFromObservation(log([])()), new Set())
})

test('a failed history read releases its lease and can be retried', async () => {
  let leases = 0
  let readable = false
  const data = {
    async readEvents() {
      if (!readable) throw new Error('unavailable')
      return [call('1', 'html'), result('1')]
    },
  }
  const ctx = {
    get() {},
    agents: { get() {} },
    workingDirectory: { defaultDirectory: '/project' },
    skills: { async snapshot() { return { skills: [], complete: true } } },
    sessionQuery: {
      async observeSession() {
        leases++
        return { data, header: {}, cursor: 1, [Symbol.dispose]() { leases-- } }
      },
    },
  }
  const read = () => discover(ctx as unknown as Context, 'session', new AbortController().signal)
  await assert.rejects(read(), /unavailable/)
  assert.equal(leases, 0)
  readable = true
  assert.deepEqual((await read()).loaded, new Set(['html']))
  assert.equal(leases, 0)
})

test('skill calls can span history batches and cancelled scans can be retried', async () => {
  const events = [...Array(255).fill(null), call('id', 'hello'), result('id')]
  const observation = log(events)()
  await assert.rejects(namesFromObservation(observation, AbortSignal.abort()), { name: 'AbortError' })
  assert.deepEqual(await namesFromObservation(observation), new Set(['hello']))
})
