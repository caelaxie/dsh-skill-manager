import { LlmAdapter } from '@deepseek-ai/dsh-llm'

class OfflineModel extends LlmAdapter {
  async listModels() { return [await this.resolveModel('fixture', 'offline-test')] }

  async *stream() {
    const text = 'Offline test response'
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text }
    yield { type: 'block-end', index: 0, block: { type: 'text', text } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

export const inject = ['llm']
export function apply(ctx) {
  ctx.llm.registerAdapter(['fixture'], new OfflineModel())
}
