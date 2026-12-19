---
title: "Limit tool calls per assistant reply"
labels:
  - "area: backend"
  - "level: medium"
  - "type: feature"
  - "wave: 2"
---

**Read the acceptance criteria before you claim. A PR that doesn't meet them will be closed and the issue released.**

## Why

As more tools are added, a confused model could call tools in a loop. That wastes free-tier API quota and keeps the user waiting. LangChain ships middleware that caps tool calls per run.

## What to build

Add LangChain's `toolCallLimitMiddleware` to the agent with a named per-reply limit. When the limit is reached, the model is told and answers with what it has, instead of the request failing.

## Acceptance criteria

- [ ] `server/src/agent/agent.ts` adds `toolCallLimitMiddleware` from `langchain` to `middleware`, with `runLimit` set to a named, exported constant (e.g. `MAX_TOOL_CALLS_PER_REPLY = 6`) and `exitBehavior: 'continue'`.
- [ ] The limit is a code constant, not a new environment variable.
- [ ] A normal reply with fewer tool calls than the limit behaves exactly as before; the existing `streamAgentReply` tests still pass unchanged.
- [ ] A new `server/src/agent/agent.test.ts` uses `ScriptedModel` to request one more tool call than the limit across several model turns, then a final answer. It checks that the tool runs at most the limit and that the agent still returns the final answer.
- [ ] No test calls a real LLM or network.
- [ ] `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` pass in `server/`.

## Files you'll probably touch

- `server/src/agent/agent.ts`
- `server/src/agent/agent.test.ts`

## Out of scope

- Per-tool limits, per-thread limits, model-call limits and showing the limit in the UI.
- This issue is independent; do not make it depend on another wave issue.

## Hints

- Read the JSDoc in `server/node_modules/langchain/dist/agents/middleware/toolCallLimit.d.ts`. With `exitBehavior: 'continue'`, blocked calls get an error `ToolMessage`, and the model decides what to do next.
- `buildAgent(model)` accepts a test model. See `server/src/agent/streamAgentReply.test.ts` for building an `AIMessage` with `tool_calls` and running the agent with `ScriptedModel`.
- `buildAgent` uses the registered tools, so let the scripted model call `calculator` and count the `ToolMessage`s in the result that hold a real answer instead of the limit error.
