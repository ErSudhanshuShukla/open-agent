import bcrypt from 'bcryptjs';
import type { RequestHandler, Response } from 'express';
import { matchedData } from 'express-validator';
import jwt from 'jsonwebtoken';
import { Types } from 'mongoose';
import { config } from '../config/env.js';
import { userDAO } from '../DAO/user.dao.js';
import type { UserDAO } from '../DAO/user.dao.js';
import { AppError } from '../utils/AppError.js';
import { sendSuccess } from '../utils/apiResponse.js';
import {
  createAccessToken,
  createRefreshToken,
  hashRefreshToken,
  refreshCookieName,
  refreshCookieOptions,
} from '../utils/tokens.js';
import type { LoginInput, PublicUser, RegisterInput, User, VerifiedGoogleIdentity } from '../types/user.js';

function publicUser(user: { _id: { toString(): string }; name: string; email: string }): PublicUser {
  return { id: user._id.toString(), name: user.name, email: user.email };
}

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
}

/** Handles registration, login, token rotation, logout, and the current-user endpoint. */
export class AuthController {
  constructor(private readonly users: UserDAO = userDAO) {}

  private async setRefreshCookie(res: Response, user: User): Promise<void> {
    const userId = user._id.toString();
    const refreshToken = createRefreshToken(userId);
    await this.users.updateRefreshToken(userId, hashRefreshToken(refreshToken));
    res.cookie(refreshCookieName, refreshToken, refreshCookieOptions());
  }

  private async issueSession(res: Response, user: User, status: number, message: string): Promise<void> {
    const accessToken = createAccessToken(user._id.toString());
    await this.setRefreshCookie(res, user);
    sendSuccess(res, status, message, { user: publicUser(user), accessToken });
  }

  private async linkGoogleAccount(email: string, identity: VerifiedGoogleIdentity): Promise<User> {
    try {
      const linked = await this.users.linkGoogleId(email, identity.googleId);
      if (linked) return linked;
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
    }

    const linkedElsewhere = await this.users.findByGoogleId(identity.googleId);
    if (linkedElsewhere) return linkedElsewhere;
    throw new AppError(409, 'GOOGLE_ACCOUNT_CONFLICT', 'This Google account could not be linked');
  }

  private async findOrCreateGoogleUser(identity: VerifiedGoogleIdentity): Promise<User> {
    const linked = await this.users.findByGoogleId(identity.googleId);
    if (linked) return linked;

    const existing = await this.users.findByEmail(identity.email, { includeGoogleId: true });
    if (existing) {
      if (existing.googleId === identity.googleId) return existing;
      if (existing.googleId) {
        throw new AppError(
          409,
          'GOOGLE_ACCOUNT_CONFLICT',
          'This email is linked to a different Google account',
        );
      }
      return this.linkGoogleAccount(existing.email, identity);
    }

    const suggestedName = identity.name?.trim() || identity.email.split('@')[0] || 'Google user';
    try {
      return await this.users.createWithGoogle({
        name: suggestedName.slice(0, 60),
        email: identity.email,
        googleId: identity.googleId,
      });
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;

      const concurrentGoogleUser = await this.users.findByGoogleId(identity.googleId);
      if (concurrentGoogleUser) return concurrentGoogleUser;

      const concurrentEmailUser = await this.users.findByEmail(identity.email, { includeGoogleId: true });
      if (!concurrentEmailUser) throw error;
      if (concurrentEmailUser.googleId === identity.googleId) {
        return concurrentEmailUser;
      }
      if (concurrentEmailUser.googleId) {
        throw new AppError(
          409,
          'GOOGLE_ACCOUNT_CONFLICT',
          'This email is linked to a different Google account',
        );
      }
      return this.linkGoogleAccount(concurrentEmailUser.email, identity);
    }
  }

  /** Registers a user and issues access and refresh tokens. */
  register: RequestHandler = async (req, res) => {
    const input = matchedData<RegisterInput>(req);
    const existing = await this.users.findByEmail(input.email);
    if (existing) throw new AppError(409, 'EMAIL_TAKEN', 'Email is already registered');

    const passwordHash = await bcrypt.hash(input.password, 12);
    const user = await this.users.create({ name: input.name, email: input.email, passwordHash });
    await this.issueSession(res, user, 201, 'Account created');
  };

  /** Authenticates credentials without revealing which value was incorrect. */
  login: RequestHandler = async (req, res) => {
    const input = matchedData<LoginInput>(req);
    const user = await this.users.findByEmail(input.email, { includePassword: true });
    if (!user?.passwordHash || !(await bcrypt.compare(input.password, user.passwordHash))) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect');
    }

    await this.issueSession(res, user, 200, 'Login successful');
  };

  /** Signs in with the verified Google identity and returns the browser to the app. */
  googleLogin: RequestHandler = async (req, res) => {
    const identity = req.user?.googleIdentity;
    if (!identity) throw new AppError(401, 'INVALID_GOOGLE_CREDENTIAL', 'Google sign-in failed');
    try {
      const user = await this.findOrCreateGoogleUser(identity);
      await this.setRefreshCookie(res, user);
    } catch (error) {
      if (!(error instanceof AppError) || error.code !== 'GOOGLE_ACCOUNT_CONFLICT') throw error;
      res.redirect('/login?google=conflict');
      return;
    }
    res.redirect('/chats');
  };

  /** Validates and rotates the persisted refresh token. */
  refresh: RequestHandler = async (req, res) => {
    const token: unknown = req.cookies?.[refreshCookieName];
    if (typeof token !== 'string') {
      throw new AppError(401, 'INVALID_TOKEN', 'The refresh token is invalid');
    }

    let subject: string | undefined;
    try {
      const payload = jwt.verify(token, config.jwtRefreshSecret);
      if (typeof payload === 'object' && typeof payload.sub === 'string') subject = payload.sub;
    } catch {
      const decoded = jwt.decode(token);
      if (
        typeof decoded === 'object' &&
        decoded !== null &&
        typeof decoded.sub === 'string' &&
        Types.ObjectId.isValid(decoded.sub)
      ) {
        await this.users.clearRefreshToken(decoded.sub);
      }
      throw new AppError(401, 'INVALID_TOKEN', 'The refresh token is invalid');
    }
    if (!subject || !Types.ObjectId.isValid(subject)) {
      throw new AppError(401, 'INVALID_TOKEN', 'The refresh token is invalid');
    }

    const account = await this.users.findById(subject, { includeRefreshToken: true });
    if (!account || account.refreshTokenHash !== hashRefreshToken(token)) {
      if (account) await this.users.clearRefreshToken(subject);
      throw new AppError(401, 'INVALID_TOKEN', 'The refresh token is invalid');
    }

    const accessToken = createAccessToken(subject);
    const refreshToken = createRefreshToken(subject);
    await this.users.updateRefreshToken(subject, hashRefreshToken(refreshToken));
    res.cookie(refreshCookieName, refreshToken, refreshCookieOptions());
    sendSuccess(res, 200, 'Session refreshed', { accessToken });
  };

  /** Clears a user's refresh-token hash when possible and expires the cookie. */
  logout: RequestHandler = async (req, res) => {
    const token: unknown = req.cookies?.[refreshCookieName];
    if (typeof token === 'string') {
      const decoded = jwt.decode(token);
      if (
        typeof decoded === 'object' &&
        decoded !== null &&
        typeof decoded.sub === 'string' &&
        Types.ObjectId.isValid(decoded.sub)
      ) {
        await this.users.clearRefreshToken(decoded.sub);
      }
    }
    res.clearCookie(refreshCookieName, refreshCookieOptions());
    sendSuccess(res, 200, 'Logged out', {});
  };

  /** Returns the authenticated user's public profile. */
  me: RequestHandler = async (req, res) => {
    const user = req.userId ? await this.users.findById(req.userId, { includePassword: true }) : null;
    if (!user) throw new AppError(404, 'NOT_FOUND', 'User not found');
    sendSuccess(res, 200, 'Current user', {
      user: publicUser(user),
      hasPassword: Boolean(user.passwordHash),
    });
  };

  /** Updates the authenticated user's display name. */
  updateMe: RequestHandler = async (req, res) => {
    const { name } = matchedData<{ name: string }>(req);
    const user = req.userId ? await this.users.updateName(req.userId, name) : null;
    if (!user) throw new AppError(404, 'NOT_FOUND', 'User not found');
    sendSuccess(res, 200, 'Profile updated', { user: publicUser(user) });
  };

  /** Changes the password and ends the current session. */
  changePassword: RequestHandler = async (req, res) => {
    const input = matchedData<{ currentPassword: string; newPassword: string }>(req);
    const user = req.userId ? await this.users.findById(req.userId, { includePassword: true }) : null;
    if (!user) throw new AppError(404, 'NOT_FOUND', 'User not found');
    if (!user.passwordHash) {
      throw new AppError(400, 'NO_PASSWORD', 'This account signs in with Google and has no password');
    }
    if (!(await bcrypt.compare(input.currentPassword, user.passwordHash))) {
      throw new AppError(400, 'INVALID_CURRENT_PASSWORD', 'Current password is incorrect');
    }

    await this.users.updatePassword(user._id.toString(), await bcrypt.hash(input.newPassword, 12));
    res.clearCookie(refreshCookieName, refreshCookieOptions());
    sendSuccess(res, 200, 'Password changed; please log in again', {});
  };
}

/** Shared controller for the production router. */
export const authController = new AuthController();
