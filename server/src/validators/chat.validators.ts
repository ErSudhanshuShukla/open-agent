import { body, param, query } from 'express-validator';
import { responseStyleNames } from '../agent/responseStyles.js';
import { tools } from '../agent/toolRegistry.js';

const toolNames = new Set(tools.map((tool) => tool.name));

function validDisabledTools(value: unknown): boolean {
  return Array.isArray(value)
    && value.length <= toolNames.size
    && new Set(value).size === value.length
    && value.every((name: unknown) => typeof name === 'string' && toolNames.has(name));
}

const disabledToolsValidator = () => body('disabledTools').isArray().bail()
  .custom(validDisabledTools).withMessage('Disabled tools must contain unique registered tool names');

/** Largest JSON-encoded attachment text accepted. */
export const MAX_ATTACHMENT_JSON_BYTES = 64 * 1024;

function isStrictAttachment(value: unknown): value is { name: string; text: string } {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const attachment = value as Record<string, unknown>;
  return Object.keys(attachment).length === 2
    && Object.hasOwn(attachment, 'name')
    && Object.hasOwn(attachment, 'text')
    && typeof attachment.name === 'string'
    && attachment.name.length > 0
    && typeof attachment.text === 'string'
    && attachment.text.length > 0;
}

function validAttachmentNameLength(value: unknown): boolean {
  return isStrictAttachment(value) && value.name.length <= 255;
}

function hasPlainTextFilename(value: unknown): boolean {
  return isStrictAttachment(value) && /\.txt$/i.test(value.name);
}

function fitsAttachmentJsonByteLimit(value: unknown): boolean {
  return isStrictAttachment(value)
    && Buffer.byteLength(JSON.stringify(value.text), 'utf8') <= MAX_ATTACHMENT_JSON_BYTES;
}

function hasNoNulInAttachmentText(value: unknown): boolean {
  return isStrictAttachment(value) && !value.text.includes('\u0000');
}

const styleValidator = () => body('style').isString().bail().isIn(responseStyleNames)
  .withMessage(`Style must be one of: ${responseStyleNames.join(', ')}`);

/** Validates a conversation route identifier. */
export const conversationIdValidators = [
  param('conversationId').isMongoId().withMessage('Invalid conversation id'),
];

/** Validates a trimmed message and the optional conversation it continues. */
export const sendMessageValidators = [
  body('content')
    .isString()
    .bail()
    .trim()
    .isLength({ min: 1, max: 4000 })
    .withMessage('Message must be 1–4000 characters'),
  body('conversationId').optional().isString().bail().isMongoId().withMessage('Invalid conversation id'),
  body('attachment')
    .optional()
    .isObject()
    .bail()
    .custom(isStrictAttachment)
    .withMessage('Attachment must contain exactly a non-empty name and text')
    .bail()
    .custom(validAttachmentNameLength)
    .withMessage('Attachment name must be 1–255 characters')
    .bail()
    .custom(hasPlainTextFilename)
    .withMessage('Only plain text (.txt) files are supported')
    .bail()
    .custom(fitsAttachmentJsonByteLimit)
    .withMessage('Attachment text must be no larger than 64 KB when JSON-encoded')
    .bail()
    .custom(hasNoNulInAttachmentText)
    .withMessage('Attachment text must not contain a NUL character'),
  disabledToolsValidator().optional(),
  styleValidator().optional(),
];

/** Validates the conversation id and replacement title for a rename request. */
export const renameConversationValidators = [
  param('conversationId').isMongoId().withMessage('Invalid conversation id'),
  body('title')
    .isString()
    .bail()
    .trim()
    .isLength({ min: 1, max: 80 })
    .withMessage('Title must be 1–80 characters'),
];

/** Validates a conversation pin or unpin request. */
export const pinConversationValidators = [
  param('conversationId').isMongoId().withMessage('Invalid conversation id'),
  body('pinned')
    .custom((value) => typeof value === 'boolean')
    .withMessage('Pinned must be a boolean'),
];

/** Validates the conversation and message identifiers for branching. */
export const branchMessageValidators = [
  param('conversationId').isMongoId().withMessage('Invalid conversation id'),
  param('messageId').isMongoId().withMessage('Invalid message id'),
];

/** Validates the conversation id and its replacement disabled-tool list. */
export const conversationToolsValidators = [
  param('conversationId').isMongoId().withMessage('Invalid conversation id'),
  disabledToolsValidator(),
];

/** Validates a search query across conversations. */
export const searchConversationValidators = [
  query('q')
    .isString()
    .bail()
    .trim()
    .isLength({ min: 2, max: 100 })
    .withMessage('Search query must be 2–100 characters'),
];

/** Validates the conversation id and its replacement response style. */
export const conversationStyleValidators = [
  param('conversationId').isMongoId().withMessage('Invalid conversation id'),
  styleValidator(),
];
