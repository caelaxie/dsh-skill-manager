import { createTypertRemoteInfo } from '@deepseek-ai/dsh-typert-protocol/remote-info'
import type { TypertRemoteMethodSpec } from '@deepseek-ai/dsh-typert-protocol'
import { z } from 'zod'
import { name as packageName } from '../package.json'
import type { Change, SkillView, Target } from './shared.ts'

const target = z.strictObject({ sessionId: z.string().min(1).optional() }) satisfies z.ZodType<Target>
const change = target.extend({
  name: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  available: z.boolean(),
}) satisfies z.ZodType<Change>
const view = z.strictObject({
  complete: z.boolean(),
  skills: z.array(z.strictObject({
    name: z.string(), provider: z.string(), source: z.string(), description: z.string(),
    path: z.string().optional(), available: z.boolean(), loaded: z.boolean(),
    modelInvocable: z.boolean(), userInvocable: z.boolean(),
  })),
}) satisfies z.ZodType<SkillView>

function codec(label: string, schema: z.ZodType) {
  return {
    mode: 'strict' as const,
    typeSymbol: packageName + '#' + label,
    create: () => schema,
    get jsonSchema() { return z.toJSONSchema(schema) },
  }
}

function method(name: string, request: z.ZodType): TypertRemoteMethodSpec {
  const input = codec(name, request)
  return {
    service: 'skillManager', invocation: { kind: 'direct' },
    parameters: [{ name: 'request', source: 'json', codec: input, strictCodec: input }],
    cancellation: { parameter: 'signal' },
    result: codec('SkillView', view),
  }
}

export const remote = createTypertRemoteInfo({
  package: packageName,
  methods: {
    'skillManager/list': method('Target', target),
    'skillManager/set': method('Change', change),
  },
}, z)

export const TYPERT = {
  package: remote.package,
  face: 'host',
  schemas: [],
  get invocations() { return remote.descriptors },
  model: { services: [], events: [], objects: [] },
}
