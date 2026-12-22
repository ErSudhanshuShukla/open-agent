import { BaseChatModel } from '@langchain/core/language_models/chat_models';
import type { BaseMessage } from '@langchain/core/messages';
import type { CallbackManagerForLLMRun } from '@langchain/core/callbacks/manager';
import type { ChatResult } from '@langchain/core/outputs';

/** Returns a predetermined model response for each agent model call. */
export class ScriptedModel extends BaseChatModel {
  private nextResponse = 0;

  /** The messages each model call received, so tests can inspect prompts. */
  readonly calls: BaseMessage[][] = [];

  constructor(private readonly responses: BaseMessage[]) {
    super({});
  }

  /** Identifies this local-only model implementation. */
  _llmType(): string {
    return 'scripted-test-model';
  }

  /** Returns the next scripted response without network access. */
  async _generate(
    _messages: BaseMessage[],
    _options: this['ParsedCallOptions'],
    _runManager?: CallbackManagerForLLMRun,
  ): Promise<ChatResult> {
    this.calls.push(_messages);
    const message = this.responses[this.nextResponse];
    if (!message) throw new Error('ScriptedModel has no response left');
    this.nextResponse += 1;
    return {
      generations: [
        {
          text: typeof message.content === 'string' ? message.content : JSON.stringify(message.content),
          message,
        },
      ],
    };
  }

  /** Accepts agent tools while keeping the scripted response sequence unchanged. */
  bindTools() {
    return this;
  }
}
