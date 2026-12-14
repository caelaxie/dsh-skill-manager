import type { Context } from '@deepseek-ai/cordis'
import { scopeParentOf } from '@deepseek-ai/dsh-scope'
import type { SkillCatalogSnapshot, SkillRegistry } from '@deepseek-ai/dsh-skill'
import { namesFromObservation, type HistoryObservation } from './history.ts'
import type { Agent } from './policy.ts'
import type { SkillRow, SkillView } from './shared.ts'

interface Observation extends HistoryObservation {
  header: { cwd?: string }
  projections?: { values: { workingDirectory?: string; agentPreset?: string | null } }
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    workingDirectory: {
      defaultDirectory: string
      ensure(agent: Agent, signal: AbortSignal): Promise<string>
      host(session: Agent['session']): { id: string; cwd: string } | undefined
    }
    sessionQuery: { observeSession(id: string, options: { signal: AbortSignal }): Promise<Observation> }
    agentPresets: {
      acquireScope(id?: string): Promise<AsyncDisposable & { key: object }>
      serviceFor(agent: Agent, name: 'skills'): SkillRegistry | undefined
    }
  }
}

export interface Catalog extends SkillCatalogSnapshot {
  loaded: Set<string>
}

export async function discover(ctx: Context, sessionId: string | undefined, signal: AbortSignal): Promise<Catalog> {
  const observation = sessionId === undefined ? undefined : await ctx.sessionQuery.observeSession(sessionId, { signal })
  try {
    const live = sessionId === undefined ? undefined : ctx.agents.get(sessionId)
    const values = observation?.projections?.values
    const presets = ctx.get('agentPresets')
    const lease = live ? undefined : await presets?.acquireScope(values?.agentPreset ?? undefined)
    try {
      const registry = (live && presets?.serviceFor(live, 'skills')) ?? ctx.skills
      const host = live && ctx.workingDirectory.host(live.session)
      const cwd = host?.cwd ?? (live ? await ctx.workingDirectory.ensure(live, signal)
        : values?.workingDirectory ?? observation?.header.cwd ?? ctx.workingDirectory.defaultDirectory)
      // Read through the preset, before the per-agent masks, to keep disabled
      // skills discoverable and preserve their real source and invocation flags.
      const scope = live ? scopeParentOf(live) : lease?.key
      const snapshot = await registry.snapshot({ scope, cwd, host: host?.id, signal })
      const loaded = observation ? await namesFromObservation(observation, signal) : new Set<string>()
      return { ...snapshot, loaded }
    } finally {
      await lease?.[Symbol.asyncDispose]()
    }
  } finally {
    observation?.[Symbol.dispose]()
  }
}

export function present(catalog: Catalog, disabled: ReadonlySet<string>): SkillView {
  const missing = new Set(catalog.loaded)
  const skills: SkillRow[] = catalog.skills.map(skill => {
    const { name, description, provider, source, path, invocation } = skill
    missing.delete(name)
    return {
      name, description, provider, source, ...(path ? { path } : {}),
      loaded: catalog.loaded.has(name),
      available: !disabled.has(name) && (invocation.modelInvocable || invocation.userInvocable),
      modelInvocable: invocation.modelInvocable,
      userInvocable: invocation.userInvocable,
    }
  })
  for (const name of missing) {
    skills.push({
      name, description: 'Previously loaded. No longer in this catalog.', provider: 'history', source: 'history',
      available: false, loaded: true, modelInvocable: false, userInvocable: false,
    })
  }
  return { skills, complete: catalog.complete }
}
