import assert from 'node:assert/strict'
import test from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import { bindScopeParent } from '@deepseek-ai/dsh-scope'
import SkillRegistry from '@deepseek-ai/dsh-skill'
import { attachPolicy } from '../src/policy.ts'
import { present } from '../src/catalog.ts'

test('one agent can turn a skill off and on without affecting another agent or changing history', async t => {
  const ctx = new Context()
  const registry = ctx.plugin(SkillRegistry)
  await registry.inertia
  t.after(async () => { await registry.dispose() })
  ctx.skills.register({ name: 'hello', description: 'Greeting', source: 'runtime', content: 'Welcome' })
  const first = { ctx, session: { id: 'first' } }
  const second = { ctx, session: { id: 'second' } }
  const preset = {}
  bindScopeParent(first, preset)
  bindScopeParent(second, preset)
  const original = await ctx.skills.snapshot({ scope: preset })
  let mask!: ReturnType<typeof attachPolicy>
  const owner = await ctx.inject(['skills'], scope => {
    mask = attachPolicy(scope, first, new Set(['hello']))
  })
  t.after(async () => { await owner.dispose() })
  const visible = async (scope: object) => (await ctx.skills.list({ scope })).filter(
    s => s.invocation.userInvocable || s.invocation.modelInvocable,
  ).map(s => s.name)
  assert.deepEqual(await visible(first), [])
  assert.equal(await ctx.skills.get('hello', { scope: first }), undefined)
  assert.deepEqual(await visible(second), ['hello'])
  assert.deepEqual(await ctx.skills.snapshot({ scope: preset }), original)
  mask.update(new Set())
  assert.deepEqual(await visible(first), ['hello'])
  assert.equal((await ctx.skills.get('hello', { scope: first }))?.content, 'Welcome')
  mask.update(new Set(['hello']))
  assert.deepEqual(await visible(first), [])
  const { skills } = present({ ...original, loaded: new Set(['hello','removed']) }, new Set(['hello']))
  assert.deepEqual(skills.map(s => [s.name, s.available, s.loaded]), [
    ['hello', false, true], ['removed', false, true],
  ])
  await mask.dispose()
  assert.deepEqual(await visible(first), ['hello'])
})
