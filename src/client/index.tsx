import { useEffect, useRef, useState, useSyncExternalStore, type ComponentType } from 'react'
import type { SkillRow, SkillView, Change, Target } from '../shared.ts'
import styles from './styles.css?inline'

type Result = { ok: true; value: SkillView } | { ok: false; error: { message: string } }
type Release = () => void
interface Source { subscribe(listener: () => void): Release }
interface SkillAPI {
  list(target: Target, signal: AbortSignal): Promise<Result>
  set(change: Change, signal: AbortSignal): Promise<Result>
}
interface Slot {
  name: string
  id: string
  order?: number
  label?: () => string
  inject?: (sessionId: string) => object
}
interface SessionEvents extends Source {
  getSnapshot(): {
    change: { kind: 'append'; entries: readonly { event: { type: string } }[] }
      | { kind: 'replace' | 'prepend' | 'settle-assistant' }
  }
}
export interface ClientContext {
  slots: {
    inject(key: string, register: () => Release): Release
    register<P>(options: Slot, component: ComponentType<P>): Release
    entriesOfSlot(key: string): readonly { store?: { create(): { actions: { openSection?(id: string): void } } } }[]
  }
  remote: { skillManager: SkillAPI }
  locale: Source & { getSnapshot(): { active: string } }
  sessions: { binding(id: string): { eventSource: SessionEvents } | undefined }
}

const en = {
  sourceNames: new Map([
    ['user-agents', 'Personal · .agents'], ['user-dsh', 'Personal · .dsh'],
    ['project-agents', 'Project · .agents'], ['project-dsh', 'Project · .dsh'],
    ['runtime', 'Runtime'], ['custom', 'Custom'], ['bundled', 'Built-in'], ['history', 'History'],
  ]),
  skills: 'Skills', title: 'Session skills', defaults: 'New session defaults', done: 'Done',
  here: 'Changes take effect on the next step in this session only. Previously loaded instructions stay in the conversation.',
  future: 'Choose which skills are available in new sessions. Open sessions keep their own settings.',
  all: 'All', available: 'Available', loaded: 'Loaded', unloaded: 'Not loaded', instructions: 'Instructions',
  search: 'Search skills', source: 'Source', sources: 'All sources', skill: 'Skill', provider: 'Provider',
  retry: 'Retry', undo: 'Undo', clear: 'Show all skills', loading: 'Loading skills…',
  partial: 'Some skill sources could not be checked.', empty: 'No skills found.', noMatch: 'No matching skills.',
  noneLoaded: 'No instructions loaded yet.', noneAvailable: 'No skills available for the next step.',
  inSession: 'in this session', inDefaults: 'in new sessions', enabled: 'enabled', disabled: 'disabled',
  remains: 'Its instructions stay in the conversation.', manual: 'User invocation only', model: 'Model invocation only',
  neither: 'This skill cannot be invoked.', saved: 'Change undone.',
}
const zh: typeof en = {
  sourceNames: new Map([
    ['user-agents', '个人 · .agents'], ['user-dsh', '个人 · .dsh'],
    ['project-agents', '项目 · .agents'], ['project-dsh', '项目 · .dsh'],
    ['runtime', '运行时'], ['custom', '自定义'], ['bundled', '内置'], ['history', '历史'],
  ]),
  skills: '技能', title: '会话技能', defaults: '新会话默认设置', done: '完成',
  here: '更改仅对当前会话生效，从下一步开始应用。已加载的指令仍会保留在对话中。',
  future: '选择新会话中默认可用的技能。已打开的会话保留各自的设置。',
  all: '全部', available: '可用', loaded: '已加载', unloaded: '未加载', instructions: '指令',
  search: '搜索技能', source: '来源', sources: '全部来源', skill: '技能', provider: '提供方',
  retry: '重试', undo: '撤销', clear: '显示全部技能', loading: '加载技能中…',
  partial: '未能检查部分技能来源。', empty: '没有找到技能。', noMatch: '没有匹配的技能。',
  noneLoaded: '尚未加载技能指令。', noneAvailable: '下一步没有可用的技能。',
  inSession: '当前会话', inDefaults: '新会话', enabled: '已启用', disabled: '已停用',
  remains: '该技能的指令仍会保留在对话中。', manual: '仅限用户调用', model: '仅限模型调用',
  neither: '无法调用该技能。', saved: '已撤销更改。',
}

type Screen = { kind: 'session'; id: string; events?: SessionEvents; openDefaults?: () => void } | { kind: 'defaults' }
interface PanelProps {
  screen: Screen
  api: SkillAPI
  locale: ClientContext['locale']
  close?: () => void
}
type Filter = 'all' | 'available' | 'loaded'
type Feedback = { change: Change; undo: boolean; loaded: boolean }

function useSkills({ api, screen }: PanelProps) {
  const [view, setView] = useState<SkillView>()
  const [error, setError] = useState<string>()
  const [writing, setWriting] = useState(false)
  const [feedback, setFeedback] = useState<Feedback>()
  const read = useRef<AbortController | undefined>(undefined)
  const saving = useRef(false)
  const refreshAfterSave = useRef(false)
  const target: Target = screen.kind === 'session' ? { sessionId: screen.id } : {}

  async function refresh() {
    if (saving.current) {
      refreshAfterSave.current = true
      return
    }
    read.current?.abort()
    const request = new AbortController()
    read.current = request
    try {
      const result = await api.list(target, request.signal)
      if (request.signal.aborted) return
      if (!result.ok) throw new Error(result.error.message)
      setView(result.value)
      setError(undefined)
    } catch (cause) {
      if (!request.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  useEffect(() => {
    void refresh()
    const events = screen.kind === 'session' ? screen.events : undefined
    let timer: number | undefined
    const stop = events?.subscribe(() => {
      const { change } = events.getSnapshot()
      if (change.kind !== 'replace' && !(change.kind === 'append' && change.entries.some(({ event }) =>
        ['user/message', 'tool/result', 'tool/ptc-dispatch', 'turn/end'].includes(event.type)))) return
      window.clearTimeout(timer)
      timer = window.setTimeout(() => void refresh(), 150)
    })
    const onFocus = () => void refresh()
    window.addEventListener('focus', onFocus)
    return () => {
      stop?.()
      window.clearTimeout(timer)
      refreshAfterSave.current = false
      window.removeEventListener('focus', onFocus)
      read.current?.abort()
    }
  }, [api, screen])

  useEffect(() => {
    if (!feedback) return
    const timer = window.setTimeout(() => setFeedback(undefined), 4500)
    return () => window.clearTimeout(timer)
  }, [feedback])

  async function save(name: string, available: boolean, undo = false) {
    if (saving.current) return
    saving.current = true
    setWriting(true)
    setFeedback(undefined)
    read.current?.abort()
    const change = { ...target, name, available }
    try {
      const result = await api.set(change, AbortSignal.timeout(30_000))
      if (!result.ok) throw new Error(result.error.message)
      setView(result.value)
      setError(undefined)
      setFeedback({ change, undo, loaded: result.value.skills.some(skill => skill.name === name && skill.loaded) })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      saving.current = false
      setWriting(false)
      if (refreshAfterSave.current) {
        refreshAfterSave.current = false
        void refresh()
      }
    }
  }
  return { view, writing, save, refresh, feedback, error }
}

const paths = {
  gear: 'M10 2h4l.8 2.6 2 .9 2.6-1.1 2 3.5-2.1 2.1v4l2.1 2.1-2 3.5-2.6-1.1-2 .9L14 22h-4l-.8-2.6-2-.9-2.6 1.1-2-3.5L4.7 14v-4L2.6 7.9l2-3.5 2.6 1.1 2-.9ZM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
  layers: 'M2 7l10-5 10 5-10 5L2 7Zm0 5 10 5 10-5M2 17l10 5 10-5',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
  check: 'M5 12l4.5 4.5L20 6',
  code: 'M7 6l-5 6 5 6M17 6l5 6-5 6M14 4l-4 16',
  file: 'M14 2H6Q4 2 4 4v16q0 2 2 2h12q2 0 2-2V8Zm0 0v6h6M8 12h8M8 16h5',
  monitor: 'M4 3h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V5q0-2 2-2ZM12 17v4M8 21h8M6 7h4',
  terminal: 'M5 6l6 6-6 6m8 0h7',
  sparkle: 'M10 4Q11 12 18 13 11 14 10 22 9 14 2 13 9 12 10 4Zm8-3v6m-3-3h6m-1 12v4m-2-2h4',
}
function Icon({ name, size = 16 }: { name: keyof typeof paths; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75"><path d={paths[name]} /></svg>
}

function glyph(name: string) {
  if (/terminal|cli\b|shell/.test(name)) return 'terminal'
  if (/browser|^control-ui|screen/.test(name)) return 'monitor'
  if (/html|code|script|dev/.test(name)) return 'code'
  if (/doc|write|note|read/.test(name)) return 'file'
  if (/design|image|clean|deslop/.test(name)) return 'sparkle'
  return 'layers'
}

interface SkillProps {
  skill: SkillRow
  defaults: boolean
  text: typeof en
  busy: boolean
  save: (name: string, available: boolean) => void
}
function Skill({ skill, defaults, text, busy, save }: SkillProps) {
  const [open, setOpen] = useState(false)
  const { name, provider, description, source, available, loaded, path, modelInvocable, userInvocable } = skill
  const icon = glyph(name)
  const label = text.sourceNames.get(source) ?? source
  const invocable = userInvocable || modelInvocable
  return <li>
    <div className="sm-row">
      <button className="sm-info" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className={'sm-icon sm-' + icon}><Icon name={icon} size={18} /></span>
        <span className="sm-copy"><strong>{name}</strong><span>{description}</span></span>
        <span className="sm-source" title={source}>{label}</span>
        {!defaults && <span className="sm-history" data-loaded={loaded}>
          {loaded && <Icon name="check" size={14} />}{loaded ? text.loaded : text.unloaded}
        </span>}
      </button>
      <button type="button" className="sm-switch" role="switch" aria-checked={available} aria-disabled={busy || !invocable}
        aria-label={`${text.available} ${name} ${defaults ? text.inDefaults : text.inSession}`}
        title={invocable ? name : text.neither}
        onClick={() => { if (!busy && invocable) save(name, !available) }}><span /></button>
    </div>
    {open && <div className="sm-detail">
      <p>{description}</p>
      <div>{text.source} · {source} &nbsp; {text.provider} · {provider}</div>
      {path && <code>{path}</code>}
      {!invocable ? text.neither : !modelInvocable ? text.manual : !userInvocable ? text.model : null}
    </div>}
  </li>
}

function Panel(props: PanelProps) {
  const { screen, close, locale } = props
  const text = useSyncExternalStore(cb => locale.subscribe(cb), () => locale.getSnapshot().active) === 'zh' ? zh : en
  const { view, writing, save, refresh, feedback, error } = useSkills(props)
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const [source, setSource] = useState('')
  const defaults = screen.kind === 'defaults'
  const skills = view?.skills ?? []
  const sources = [...new Set(skills.map(skill => skill.source))].sort()
  const counts = {
    all: skills.length,
    available: skills.filter(skill => skill.available).length,
    loaded: skills.filter(skill => skill.loaded).length,
  }
  const filters: Filter[] = ['all', 'available', 'loaded']
  const search = query.toLowerCase().trim()
  const visible = skills.filter(skill =>
    (filter === 'all' || skill[filter]) && (!source || source === skill.source) &&
    (!search || [skill.name, skill.description, skill.source, skill.provider, text.sourceNames.get(skill.source) ?? ''].some(value => value.toLowerCase().includes(search))))
  const empty = search || source ? text.noMatch : filter === 'loaded' ? text.noneLoaded :
    filter === 'available' ? text.noneAvailable : text.empty
  const change = feedback?.change
  return <section className="dsh-skill-manager" data-scope={screen.kind}>
    <style>{styles}</style>
    <div className="sm-body">
      <header>
        <h2>{defaults ? text.skills : text.title}</h2>
        {screen.kind === 'session' && screen.openDefaults &&
          <button className="sm-settings" type="button" aria-haspopup="dialog" onClick={screen.openDefaults}>
            <Icon name="gear" />{text.defaults}
          </button>}
      </header>
      <p>{defaults ? text.future : text.here}</p>
      <div className="sm-tools">
        {!defaults && <div className="sm-filters" role="group" aria-label={text.skills}>
          {filters.map(key => <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}>
            {text[key]} <span>{counts[key]}</span>
          </button>)}
        </div>}
        <label className="sm-search">
          <Icon name="search" />
          <input type="search" value={query} aria-label={text.search} placeholder={text.search}
            onChange={event => setQuery(event.currentTarget.value)} />
        </label>
        {defaults && <select value={source} onChange={event => setSource(event.currentTarget.value)} aria-label={text.source}>
          <option value="">{text.sources}</option>
          {sources.map(item => <option value={item} key={item}>{text.sourceNames.get(item) ?? item}</option>)}
        </select>}
      </div>
      {error && <div className="sm-error" role="alert">{error} <button type="button" onClick={() => void refresh()}>{text.retry}</button></div>}
      {view && !view.complete && <div className="sm-error" role="status">{text.partial} <button type="button" onClick={() => void refresh()}>{text.retry}</button></div>}
      {!view && !error && <div className="sm-empty" role="status">{text.loading}</div>}
      {view && visible.length === 0 && <div className="sm-empty">
        {empty}
        {Boolean(search || source || filter !== 'all') && <button type="button" onClick={() => {
          setFilter('all')
          setSource('')
          setQuery('')
        }}>{text.clear}</button>}
      </div>}
      {visible.length > 0 && <>
        {!defaults && <div className="sm-headings">
          <span>{text.skill}</span><span className="sm-source">{text.source}</span>
          <span className="sm-history">{text.instructions}</span><span>{text.available}</span>
        </div>}
        <ul aria-label={text.skills} aria-busy={writing}>
          {visible.map(skill => <Skill key={skill.name} skill={skill} defaults={defaults} text={text} busy={writing} save={save} />)}
        </ul>
      </>}
      {change && feedback && <div role="status" className="sm-feedback">
        <span>{feedback.undo ? text.saved : <>
          {change.name} {change.available ? text.enabled : text.disabled} {defaults ? text.inDefaults : text.inSession}
          {!defaults && !change.available && feedback.loaded && <span> · {text.remains}</span>}
        </>}</span>
        {!feedback.undo && <button type="button" onClick={() => void save(change.name, !change.available, true)}>{text.undo}</button>}
      </div>}
      {defaults && <footer>
        <span>{text.available} · {counts.available}</span>
        {close && <button type="button" disabled={writing} onClick={close}>{text.done}</button>}
      </footer>}
    </div>
  </section>
}

export const inject = ['slots', 'sessions', 'locale', 'remote']

export function apply(ctx: ClientContext) {
  const { slots, locale } = ctx
  const api = ctx.remote.skillManager
  const label = () => (locale.getSnapshot().active === 'zh' ? zh : en).skills
  const id = 'skills'

  slots.inject('conversation.view', () => slots.register({
    name: 'conversation.view', id, order: 41, label,
    inject: sessionId => {
      const actions = slots.entriesOfSlot('sidebar.settings')[0]?.store?.create().actions
      const screen: Screen = {
        kind: 'session', id: sessionId, events: ctx.sessions.binding(sessionId)?.eventSource,
        openDefaults: actions?.openSection ? () => actions.openSection?.(id) : undefined,
      }
      return { screen, api, locale }
    },
  }, (props: PanelProps) => <Panel key={props.screen.kind === 'session' ? props.screen.id : ''} {...props} />))

  slots.inject('settings.section', () => slots.register({
    name: 'settings.section', id, order: 21, label,
    inject: () => ({ screen: { kind: 'defaults' }, api, locale }),
  }, Panel))

  slots.inject('settings.section.icon', () => slots.register({
    name: 'settings.section.icon', id,
  }, ({ size }: { size: number }) => <Icon name="layers" size={size} />))
}
