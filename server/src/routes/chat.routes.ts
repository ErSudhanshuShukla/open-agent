import { Router } from 'express';
import type { ChatController } from '../controller/chat.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  conversationIdValidators,
  renameConversationValidators,
  sendMessageValidators,
} from '../validators/chat.validators.js';

/** Creates the authenticated conversation route group. */
export function createChatRouter(controller: ChatController): Router {
  const router = Router();
  router.use(requireAuth);
  router.post('/', sendMessageValidators, validate, controller.sendMessage);
  router.get('/', controller.list);
  router.patch('/:conversationId', renameConversationValidators, validate, controller.rename);
  router.get('/:conversationId/messages', conversationIdValidators, validate, controller.listMessages);
  router.get('/:conversationId', conversationIdValidators, validate, controller.get);
  return router;
}
