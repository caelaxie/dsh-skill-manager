import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import { Preferences } from './preferences.ts'
import { installPolicies } from './policy.ts'
import { discover, present } from './catalog.ts'
import type { Change, SkillView, Target } from './shared.ts'

export default class SkillManager extends TypertRemoteService {
  static inject = ['typert', 'skills', 'agents', 'sessionQuery', 'workingDirectory']
  private readonly prefs: Preferences
  private readonly refresh: ReturnType<typeof installPolicies>

  constructor(ctx: Context) {
    super(ctx, 'skillManager')
    const home = process.env.DSH_HOME || join(homedir(), '.dsh')
    this.prefs = new Preferences(join(home, 'dsh-skill-manager'))
    ctx.effect(() => () => this.prefs.close())
    this.refresh = installPolicies(ctx, this.prefs)
  }

  @Remote
  async list({ sessionId }: Target, signal: AbortSignal): Promise<SkillView> {
    const catalog = await discover(this.ctx, sessionId, signal)
    return present(catalog, this.prefs.disabled(sessionId))
  }

  @Remote
  async set({ sessionId, name, available }: Change, signal: AbortSignal): Promise<SkillView> {
    const catalog = await discover(this.ctx, sessionId, signal)
    const skill = catalog.skills.find(entry => entry.name === name)
    if (!skill || !(skill.invocation.userInvocable || skill.invocation.modelInvocable)) {
      throw new Error('Skill unavailable. Refresh the skill list.')
    }
    signal.throwIfAborted()
    this.prefs.set(name, available, sessionId)
    const disabled = this.prefs.disabled(sessionId)
    if (sessionId !== undefined) this.refresh(sessionId, disabled)
    return present(catalog, disabled)
  }
}
