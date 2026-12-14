export interface SkillRow {
  name: string
  description: string
  provider: string
  source: string
  path?: string
  available: boolean
  loaded: boolean
  modelInvocable: boolean
  userInvocable: boolean
}

export interface SkillView {
  skills: SkillRow[]
  complete: boolean
}

export interface Target { sessionId?: string }
export interface Change extends Target { name: string; available: boolean }
