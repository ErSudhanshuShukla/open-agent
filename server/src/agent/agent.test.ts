import { describe, expect, it, vi } from 'vitest';
import { AIMessage, HumanMessage, ToolMessage } from '@langchain/core/messages';
import { buildAgent, MAX_TOOL_CALLS_PER_REPLY } from './agent.js';
import { RESPONSE_STYLES, responseStyleNames, type ResponseStyle } from './responseStyles.js';
import { ScriptedModel } from '../test/scriptedModel.js';
import { tools } from './toolRegistry.js';

it('passes only enabled tools to each model without changing the registry', async () => {
  const first = new ScriptedModel([new AIMessage('First answer')]);
  const second = new ScriptedModel([new AIMessage('Second answer')]);
  const firstBind = vi.spyOn(first, 'bindTools');
  const secondBind = vi.spyOn(second, 'bindTools');
  await buildAgent(first, ['calculator']).invoke({ messages: [new HumanMessage('Hello')] });
  await buildAgent(second, ['current_time']).invoke({ messages: [new HumanMessage('Hello')] });

  const names = (spy: typeof firstBind) =>
    (spy.mock.calls[0] as unknown as [Array<{ name: string }>])[0].map((tool) => tool.name);
  expect(names(firstBind)).not.toContain('calculator');
  expect(names(firstBind)).toContain('current_time');
  expect(names(secondBind)).toContain('calculator');
  expect(names(secondBind)).not.toContain('current_time');
  expect(tools.map((tool) => tool.name)).toContain('calculator');
});

describe('buildAgent response style', () => {
  /** Runs one reply and returns the system prompt the fake model received. */
  async function promptFor(style?: ResponseStyle) {
    const model = new ScriptedModel([new AIMessage('Answer')]);
    const generate = vi.spyOn(model, '_generate');
    await buildAgent(model, [], style).invoke({ messages: [new HumanMessage('Hello')] });
    const [firstMessage] = generate.mock.calls[0]![0];
    expect(firstMessage?.type).toBe('system');
    return firstMessage!.text;
  }

  it('keeps the original prompt when the style is default or missing', async () => {
    const original = 'Use a tool whenever it can provide a more accurate answer than guessing.';
    expect(await promptFor()).toBe(original);
    expect(await promptFor('default')).toBe(original);
  });

  it.each(responseStyleNames.filter((name) => name !== 'default'))(
    'adds only the %s line after the original prompt',
    async (style) => {
      expect(RESPONSE_STYLES[style]).not.toBe('');
      expect(await promptFor(style)).toBe(`${await promptFor()}\n${RESPONSE_STYLES[style]}`);
    },
  );
});

function calculatorCalls(index: number, count: number) {
  return new AIMessage({
    content: `Calculation ${index}`,
    tool_calls: Array.from({ length: count }, (_, n) => ({
      name: 'calculator',
      args: { expression: '1 + 1' },
      id: `calculator-call-${index}-${n}`,
      type: 'tool_call' as const,
    })),
  });
}

describe('buildAgent tool call limit', () => {
  it('blocks calls above the limit and still returns the final answer', async () => {
    const turns = [
      ...Array.from({ length: MAX_TOOL_CALLS_PER_REPLY - 1 }, (_, i) => calculatorCalls(i, 1)),
      calculatorCalls(MAX_TOOL_CALLS_PER_REPLY - 1, 2),
    ];
    const agent = buildAgent(new ScriptedModel([...turns, new AIMessage('Final answer.')]));

    const result = await agent.invoke({ messages: [new HumanMessage('Keep calculating')] });

    const toolMessages = result.messages.filter((m) => ToolMessage.isInstance(m));
    const blocked = toolMessages.filter((m) => String(m.content).includes('Tool call limit exceeded'));
    const realAnswers = toolMessages.length - blocked.length;

    expect(realAnswers).toBeLessThanOrEqual(MAX_TOOL_CALLS_PER_REPLY);
    expect(blocked.length).toBeGreaterThan(0);
    expect(result.messages.at(-1)?.content).toBe('Final answer.');
  });
});

it('still returns a final answer when the blocked call is alone in its turn', async () => {
  const turns = Array.from({ length: MAX_TOOL_CALLS_PER_REPLY + 1 }, (_, i) => calculatorCalls(i, 1));
  const agent = buildAgent(new ScriptedModel([...turns, new AIMessage('Final answer.')]));

  const result = await agent.invoke({ messages: [new HumanMessage('Keep calculating')] });

  const toolMessages = result.messages.filter((m) => ToolMessage.isInstance(m));
  const blocked = toolMessages.filter((m) => String(m.content).includes('Tool call limit exceeded'));
  const realAnswers = toolMessages.length - blocked.length;

  expect(realAnswers).toBeLessThanOrEqual(MAX_TOOL_CALLS_PER_REPLY);
  expect(blocked.length).toBeGreaterThan(0);
  expect(result.messages.at(-1)?.content).toBe('Final answer.');
});

it('stops retrying after repeated blocked tool calls', async () => {
  const turns = Array.from({ length: MAX_TOOL_CALLS_PER_REPLY + 5 }, (_, i) =>
    calculatorCalls(i, 1),
  );
  const agent = buildAgent(new ScriptedModel([...turns, new AIMessage('Final answer.')]));

  const result = await agent.invoke({ messages: [new HumanMessage('Keep calculating')] });

  const blocked = result.messages.filter(
    (message) =>
      ToolMessage.isInstance(message) &&
      String(message.content).includes('Tool call limit exceeded'),
  );
  expect(blocked).toHaveLength(4);
  const last = result.messages.at(-1);
  expect(AIMessage.isInstance(last)).toBe(true);
  expect(String(last?.content).length).toBeGreaterThan(0);
});
