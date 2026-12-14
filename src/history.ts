export interface HistoryObservation extends Disposable {
  readonly cursor: number
  readonly data: {
    readEvents(from: number, toExclusive: number): Promise<readonly unknown[]>
  }
}

interface History {
  end: number
  loaded: Set<string>
  pending: Map<string, string>
}

// DSH shares an append-only data view between observations. A reopened log gets a new identity.
const histories = new WeakMap<HistoryObservation['data'], History>()

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function skillName(value: unknown): string | undefined {
  if (record(value) && typeof value.name === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value.name)) {
    return value.name
  }
}

function accept(history: History, event: unknown): void {
  if (!record(event) || !record(event.data)) return
  const { type, data } = event
  const { loaded, pending } = history
  switch (type) {
    case 'user/message': {
      const source = data.source
      if (!record(source) || source.kind !== 'skill-invocation') return
      const name = skillName(source)
      if (name) loaded.add(name)
      break
    }
    case 'tool/call': {
      if (typeof data.callId !== 'string') return
      pending.delete(data.callId)
      if (data.name !== 'skill' || typeof data.arguments !== 'string') return
      let args: unknown
      try {
        args = JSON.parse(data.arguments)
      } catch {
        return
      }
      const name = skillName(args)
      if (name) pending.set(data.callId, name)
      break
    }
    case 'tool/result': {
      const message = data.message
      if (!record(message) || typeof message.toolCallId !== 'string') return
      const name = pending.get(message.toolCallId)
      pending.delete(message.toolCallId)
      if (name && !message.isError && !data.error) loaded.add(name)
      break
    }
    case 'tool/ptc-dispatch': {
      if (data.name !== 'skill' || data.isError !== false || data.error) return
      const name = skillName(data.arguments)
      if (name) loaded.add(name)
      break
    }
    case 'turn/end':
      pending.clear()
      break
  }
}

export async function namesFromObservation({ data, cursor }: HistoryObservation, signal?: AbortSignal): Promise<Set<string>> {
  const end = cursor + 1
  const cached = histories.get(data)
  if (cached?.end === end) return new Set(cached.loaded)
  const previous = cached && cached.end < end ? cached : undefined
  const history = {
    end,
    loaded: new Set(previous?.loaded),
    pending: new Map(previous?.pending),
  }
  const batchSize = 256
  for (let from = previous?.end ?? 0; from < end; from += batchSize) {
    signal?.throwIfAborted()
    const events = await data.readEvents(from, Math.min(from + batchSize, end))
    for (const event of events) accept(history, event)
  }
  if ((histories.get(data)?.end ?? -1) < end) histories.set(data, history)
  return new Set(history.loaded)
}
