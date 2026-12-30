import { Router } from 'express';
import { authController } from '../controller/auth.controller.js';
import type { AuthController } from '../controller/auth.controller.js';
import { exportController } from '../controller/export.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import {
  createAuthRateLimit,
  createPasswordChangeRateLimit,
} from '../middleware/authRateLimit.middleware.js';
import { createGoogleOAuth } from '../middleware/googleOAuth.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  googleCallbackValidators,
  changePasswordValidators,
  loginValidators,
  registerValidators,
  updateMeValidators,
} from '../validators/auth.validators.js';

/** Creates the auth route group, with optional controller injection for tests. */
export function createAuthRouter(controller: AuthController = authController): Router {
  const router = Router();
  const rateLimit = createAuthRateLimit();
  const passwordChangeRateLimit = createPasswordChangeRateLimit();
  // Inputs per route (anything not listed is ignored):
  // POST /register: body name, email, password. POST /login: body email, password.
  // GET /google: none. GET /google/callback: query code, state (and the state cookie).
  // POST /refresh, POST /logout: the refresh cookie only, checked in the controller so a bad cookie stays a 401.
  // GET /me: Authorization header only.
  // PATCH /me: Authorization header, body name.
  // POST /change-password: Authorization header, body currentPassword, newPassword.
  router.post('/register', rateLimit, registerValidators, validate, controller.register);
  router.post('/login', rateLimit, loginValidators, validate, controller.login);
  const google = createGoogleOAuth();
  router.get('/google', rateLimit, google.initialize, google.start);
  router.get(
    '/google/callback',
    rateLimit,
    google.initialize,
    googleCallbackValidators,
    google.callback,
    controller.googleLogin,
  );
  router.post('/refresh', controller.refresh);
  router.post('/logout', controller.logout);
  router.get('/me', requireAuth, controller.me);
  router.patch('/me', requireAuth, updateMeValidators, validate, controller.updateMe);

  router.post(
    '/change-password',
    requireAuth,
    passwordChangeRateLimit,
    changePasswordValidators,
    validate,
    controller.changePassword,
  );
  router.get('/me/export', requireAuth, exportController.exportMyData);
  return router;
}
