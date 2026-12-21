
import { Router } from 'express';
import type { ToolController } from '../controller/tool.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';

/** Creates the authenticated registered-tools route. */
export function createToolRouter(controller: ToolController): Router {
  const router = Router();

  router.use(requireAuth);
  router.get('/', controller.list);

  return router;
}
