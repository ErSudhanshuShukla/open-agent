import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import mongoose from 'mongoose';
import { buildAgent } from './agent/agent.js';
import { buildSummaryAgent } from './agent/summaryAgent.js';
import { buildTitleAgent } from './agent/titleAgent.js';
import { config } from './config/env.js';
import { authController as defaultAuthController } from './controller/auth.controller.js';
import { ChatController } from './controller/chat.controller.js';
import type { AuthController } from './controller/auth.controller.js';
import { ToolController } from './controller/tool.controller.js';
import { errorMiddleware } from './middleware/error.middleware.js';
import { notFoundMiddleware } from './middleware/notFound.middleware.js';
import { createRequestId } from './middleware/requestId.middleware.js';
import { createAuthRouter } from './routes/auth.routes.js';
import { createChatRouter } from './routes/chat.routes.js';
import { createToolRouter } from './routes/tool.routes.js';
import { sendError, sendSuccess } from './utils/apiResponse.js';
import { tools } from './agent/toolRegistry.js';

/** Builds a value on first use, so the server starts before any LLM is needed. */
function lazy<T>(create: () => T): () => T {
  let value: T | undefined;
  return () => (value ??= create());
}

/** Builds the Express application without opening a database connection or listening. */
export function createApp(
  deps: {
    buildAgent?: typeof buildAgent;
    buildTitleAgent?: typeof buildTitleAgent;
    buildSummaryAgent?: typeof buildSummaryAgent;
    authController?: AuthController;
  } = {},
) {
  const app = express();
  const buildReplyAgent = deps.buildAgent ?? buildAgent;
  const defaultAgent = lazy(() => buildReplyAgent());
  const getAgent = (disabledTools: readonly string[]) =>
    disabledTools.length ? buildReplyAgent(undefined, disabledTools) : defaultAgent();
  const getTitleAgent = lazy(() => (deps.buildTitleAgent ?? buildTitleAgent)());
  const getSummaryAgent = lazy(() => (deps.buildSummaryAgent ?? buildSummaryAgent)());
  app.use(createRequestId({ logRequests: config.nodeEnv !== 'test' }));
  app.use(helmet());
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  app.use('/api/auth', createAuthRouter(deps.authController ?? defaultAuthController));
  app.use('/api/conversation', createChatRouter(new ChatController(getAgent, getTitleAgent, getSummaryAgent)));
  app.use('/api/tools', createToolRouter(new ToolController(tools)));
  app.get('/api/health', (_req, res) => {
    if (mongoose.connection.readyState !== mongoose.STATES.connected) {
      return sendError(res, 503, 'DATABASE_UNAVAILABLE', 'Service is temporarily unavailable');
    }
    return sendSuccess(res, 200, 'Service is healthy', { status: 'ok' });
  });
  app.use(notFoundMiddleware);
  app.use(errorMiddleware);
  return app;
}
