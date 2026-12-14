import { remote } from './typert.ts'
import { apply as mount, inject as dependencies, type ClientContext } from './client/index.tsx'

export const inject = dependencies

export async function apply(ctx: ClientContext & {
  inject(names: string[], setup: (owner: ClientContext) => void): PromiseLike<unknown>
  remote: { $mount(contribution: typeof remote): Promise<unknown> }
}) {
  await ctx.remote.$mount(remote)
  await ctx.inject([...dependencies, 'remote.skillManager'], mount)
}
