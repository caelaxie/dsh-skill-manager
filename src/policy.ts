import type { Context } from '@deepseek-ai/cordis'
import { createScope } from '@deepseek-ai/dsh-scope'
import { isSkillName, type SkillProviderControl } from '@deepseek-ai/dsh-skill'
import type { Preferences } from './preferences.ts'

export interface Agent {
  readonly session: { readonly id: string }
  readonly ctx: Context
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    agents: {
      list(): Agent[]
      get(id: string): Agent | undefined
    }
  }
  interface Events {
    'agent/created'(event: { agent: Agent }): undefined
    'agent/disposed'(event: { agent: Agent }): void
    'session/created'(session: { id: string; firstLifecycleSeq: number; inheritedEventCount: number }): void
  }
}

const provider = 'dsh-skill-manager'

// A nearer scope wins by name. A disabled entry has neither invocation route
// and never loads the underlying instructions, even through an explicit /name.
export function attachPolicy(ctx: Context, agent: Agent, disabled: ReadonlySet<string>) {
  const scope = createScope(ctx, agent)
  let hidden = disabled
  let control: SkillProviderControl
  scope.ctx.skills.registerProvider(registration => {
    control = registration
    return {
      name: provider,
      async list() {
        return Array.from(hidden).filter(isSkillName).map(name => ({
          name, provider, description: 'Disabled for this session', source: 'runtime',
          rank: -1, locator: name,
          invocation: { modelInvocable: false, userInvocable: false },
        }))
      },
      async get() { return undefined },
    }
  })
  return {
    update(names: ReadonlySet<string>) {
      hidden = names
      control.invalidate()
    },
    dispose: scope.dispose,
  }
}

export function installPolicies(ctx: Context, prefs: Preferences) {
  const policies = new Map<Agent, ReturnType<typeof attachPolicy>>()
  function attach(agent: Agent) {
    if (!policies.has(agent)) policies.set(agent, attachPolicy(ctx, agent, prefs.disabled(agent.session.id)))
  }
  ctx.on('session/created', session => {
    // A resumed log has events past its inherited prefix. Leave its settings intact.
    if (session.firstLifecycleSeq === session.inheritedEventCount) prefs.initialize(session.id)
  }, { global: true })
  ctx.on('agent/created', ({ agent }) => { attach(agent) }, { global: true })
  ctx.on('agent/disposed', ({ agent }) => {
    const policy = policies.get(agent)
    policies.delete(agent)
    return policy?.dispose()
  }, { global: true })
  for (const agent of ctx.agents.list()) attach(agent)
  ctx.effect(() => async () => {
    await Promise.all([...policies.values()].map(policy => policy.dispose()))
    policies.clear()
  })
  return (id: string, disabled: ReadonlySet<string>) => {
    const agent = ctx.agents.get(id)
    if (agent) policies.get(agent)?.update(disabled)
  }
}
