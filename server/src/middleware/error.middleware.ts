import type { ErrorRequestHandler } from 'express';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import { config } from '../config/env.js';
import { logJson } from './requestId.middleware.js';
import { AppError } from '../utils/AppError.js';
import { sendError } from '../utils/apiResponse.js';

/** Converts application and framework failures into the shared error envelope. */
export const errorMiddleware: ErrorRequestHandler = (error, _req, res, _next) => {
  const isAppError = error instanceof AppError;
  // Only the error name and code are logged: messages can contain secrets.
  logJson(isAppError ? 'warn' : 'error', {
    event: 'error',
    requestId: res.locals.requestId,
    errorName: error instanceof Error ? error.name : typeof error,
    ...(isAppError ? { errorCode: error.code } : {}),
    ...(config.nodeEnv === 'development' && error instanceof Error ? { stack: error.stack } : {}),
  });
  if (error instanceof AppError) {
    sendError(res, error.statusCode, error.code, error.message, error.details);
    return;
  }
  if (error instanceof mongoose.Error.CastError) {
    sendError(res, 400, 'VALIDATION_ERROR', 'Please check the request values', [
      { field: error.path, message: 'Invalid value' },
    ]);
    return;
  }
  if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
    sendError(res, 409, 'EMAIL_TAKEN', 'A record with that value already exists');
    return;
  }
  if (error instanceof jwt.JsonWebTokenError || error instanceof jwt.TokenExpiredError) {
    sendError(res, 401, 'INVALID_TOKEN', 'The token is invalid or expired');
    return;
  }
  if (error instanceof SyntaxError && 'body' in error) {
    sendError(res, 400, 'VALIDATION_ERROR', 'Malformed JSON request body');
    return;
  }
  sendError(res, 500, 'INTERNAL_ERROR', 'Something went wrong');
};
