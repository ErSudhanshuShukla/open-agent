import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { ChatOpenAI } from '@langchain/openai';
import { afterEach, describe, expect, it } from 'vitest';
import { buildAgent } from '../agent/agent.js';
import { streamAgentReply } from '../agent/streamAgentReply.js';

describe('real ChatOpenAI streaming abort handling', () => {
  const servers: Array<ReturnType<typeof createServer>> = [];

  afterEach(async () => {
    await Promise.all(
      servers.splice(0).map(
        (server) =>
          new Promise<void>((resolve) => {
            server.close(() => resolve());
          }),
      ),
    );
  });

  it('closes the provider request and sends no follow-up request when aborted mid-stream', async () => {
    let requestCount = 0;
    let markRequestClosed!: () => void;
    const requestClosed = new Promise<void>((resolve) => {
      markRequestClosed = resolve;
    });

    const server = createServer((req, res) => {
      requestCount += 1;
      req.resume();
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      res.write(
        'data: {"id":"chatcmpl-1","object":"chat.completion.chunk","created":1,"model":"fake","choices":[{"index":0,"delta":{"role":"assistant","content":"Hello"},"finish_reason":null}]}\n\n',
      );
      req.on('close', () => {
        markRequestClosed();
      });
      res.on('close', () => {
        markRequestClosed();
      });
    });
    servers.push(server);

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;

    const model = new ChatOpenAI({
      model: 'command-a-plus-05-2026',
      apiKey: 'test-key',
      temperature: 0,
      useResponsesApi: false,
      configuration: { baseURL: `http://127.0.0.1:${port}/v1` },
    });

    const controller = new AbortController();
    const agent = buildAgent(model, []);
    let sawFirstToken = false;

    const run = (async () => {
      for await (const event of streamAgentReply(agent, [{ role: 'user', content: 'Say hello' }], controller.signal)) {
        if (event.type === 'token' && !sawFirstToken) {
          sawFirstToken = true;
          controller.abort();
        }
      }
    })();

    await expect(run).rejects.toThrow();
    await requestClosed;
    // Allow a brief window to confirm the SDK does not retry or open another request.
    await new Promise((resolve) => setTimeout(resolve, 250));

    expect(sawFirstToken).toBe(true);
    expect(requestCount).toBe(1);
  });
});
