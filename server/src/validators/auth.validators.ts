import { body, query } from 'express-validator';

/** Validates and normalizes registration input. */
export const registerValidators = [
  body('name').isString().bail().trim().isLength({ min: 1, max: 60 }).withMessage('Name must be 1–60 characters'),
  body('email').isString().bail().trim().isEmail().withMessage('Enter a valid email').normalizeEmail(),
  body('password').isString().bail().isLength({ min: 8, max: 72 }).withMessage('Password must be 8–72 characters'),
];

/** Validates and normalizes login input. */
export const loginValidators = [
  body('email').isString().bail().trim().isEmail().withMessage('Enter a valid email').normalizeEmail(),
  body('password').isString().notEmpty().withMessage('Password is required'),
];

/** Validates the authorization code and state returned by Google. */
export const googleCallbackValidators = [
  query('code').isString().isLength({ min: 1 }),
  query('state').isString().matches(/^[a-f0-9]{64}$/),
];
