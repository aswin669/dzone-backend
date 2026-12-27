import crypto from 'crypto';

import bcrypt from 'bcryptjs';

import type { IUserRepository } from '../../../domain/repositories/IUserRepository';
import type { IRefreshTokenRepository } from '../../../domain/repositories/IRefreshTokenRepository';
import type { LoginResult, TokenPair } from '../../../domain/services/IAuthService';
import type {
  ICustomerAuthService,
  RegisterCustomerInput,
} from '../../../domain/services/ICustomerAuthService';
import type { IEmailService } from '../../../domain/services/IEmailService';
import {
  BadRequestError,
  ConflictError,
  UnauthorizedError,
} from '../../../utils/errors';
import {
  generateRefreshToken,
  hashRefreshToken,
} from '../../../utils/refreshToken';
import { runTransaction } from '../../../utils/transaction';

export class CustomerAuthService implements ICustomerAuthService {
  constructor(
    private readonly userRepo: IUserRepository,
    private readonly refreshTokenRepo: IRefreshTokenRepository,
    private readonly signJwt: (payload: {
      sub: string;
      email: string;
      role: 'ADMIN' | 'USER';
    }) => string,
    private readonly emailService: IEmailService,
    private readonly frontendUrl: string,
  ) {}

  async register(input: RegisterCustomerInput): Promise<LoginResult> {
    const email = input.email.trim().toLowerCase();
    const existing = await this.userRepo.findByEmail(email);
    if (existing) {
      throw new ConflictError('An account with this email already exists');
    }

    const passwordHash = await bcrypt.hash(input.password, 10);
    const { rawToken, tokenHash, expiresAt } = generateRefreshToken();
    const user = await runTransaction(async (tx) => {
      const created = await this.userRepo.create(
        { email, name: input.name ?? null, passwordHash, role: 'USER' },
        tx,
      );
      await this.refreshTokenRepo.create(
        { tokenHash, userId: created.id, expiresAt },
        tx,
      );
      return created;
    }).catch((err: { code?: string }) => {
      // Two sign-ups with the same email at once.
      if (err.code === 'P2002') {
        throw new ConflictError('An account with this email already exists');
      }
      throw err;
    });

    const accessToken = this.signJwt({
      sub: user.id,
      email: user.email,
      role: user.role,
    });

    return {
      accessToken,
      refreshToken: rawToken,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
      },
    };
  }

  async login(email: string, password: string): Promise<LoginResult> {
    const normalizedEmail = email.trim().toLowerCase();
    const user = await this.userRepo.findByEmail(normalizedEmail);
    if (!user) {
      throw new UnauthorizedError('Invalid email or password');
    }

    const matches = await bcrypt.compare(password, user.passwordHash);
    if (!matches) {
      throw new UnauthorizedError('Invalid email or password');
    }

    const accessToken = this.signJwt({
      sub: user.id,
      email: user.email,
      role: user.role,
    });

    const { rawToken, tokenHash, expiresAt } = generateRefreshToken();
    await this.refreshTokenRepo.create({
      tokenHash,
      userId: user.id,
      expiresAt,
    });

    return {
      accessToken,
      refreshToken: rawToken,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
      },
    };
  }

  async refresh(refreshToken: string): Promise<TokenPair> {
    const stored = await this.refreshTokenRepo.findByHash(
      hashRefreshToken(refreshToken),
    );
    if (
      !stored ||
      !stored.userId ||
      stored.revokedAt !== null ||
      stored.expiresAt <= new Date()
    ) {
      throw new UnauthorizedError('Invalid or expired refresh token');
    }

    const user = await this.userRepo.findById(stored.userId);
    if (!user) {
      throw new UnauthorizedError('Invalid or expired refresh token');
    }

    // Both or neither: a failure between the two would sign the person out.
    const { rawToken, tokenHash, expiresAt } = generateRefreshToken();
    await runTransaction(async (tx) => {
      if (!(await this.refreshTokenRepo.revoke(stored.id, tx))) {
        // Another request used this token a moment ago.
        throw new UnauthorizedError('Invalid or expired refresh token');
      }
      await this.refreshTokenRepo.create({ tokenHash, userId: user.id, expiresAt }, tx);
    });

    const accessToken = this.signJwt({
      sub: user.id,
      email: user.email,
      role: user.role,
    });

    return { accessToken, refreshToken: rawToken };
  }

  async logout(refreshToken: string): Promise<{ message: string }> {
    const stored = await this.refreshTokenRepo.findByHash(
      hashRefreshToken(refreshToken),
    );
    if (stored && stored.userId && !stored.revokedAt) {
      await this.refreshTokenRepo.revoke(stored.id);
    }
    return { message: 'Logged out successfully' };
  }

  async forgotPassword(email: string): Promise<{ message: string }> {
    const normalizedEmail = email.trim().toLowerCase();
    const user = await this.userRepo.findByEmail(normalizedEmail);

    if (user) {
      const rawToken = crypto.randomBytes(32).toString('hex');
      const hashedToken = crypto
        .createHash('sha256')
        .update(rawToken)
        .digest('hex');
      const resetExpires = new Date(Date.now() + 30 * 60 * 1000);

      await this.userRepo.setResetToken(user.id, hashedToken, resetExpires);

      const base = this.frontendUrl.replace(/\/+$/, '');
      const resetUrl = `${base}/#/reset-password?token=${rawToken}`;

      await this.emailService.sendMail({
        to: user.email,
        subject: 'D-Zone Password Reset Request',
        html: `<p>Hi ${user.name ?? 'there'},</p><p>Use the link below to reset your password (valid for 30 minutes):</p><p><a href="${resetUrl}">${resetUrl}</a></p>`,
        text: `Reset your password (valid for 30 minutes): ${resetUrl}`,
      });
    }

    return {
      message:
        'If that email is registered, a password reset link has been sent.',
    };
  }

  async resetPassword(
    token: string,
    newPassword: string,
  ): Promise<{ message: string }> {
    const hashedToken = crypto.createHash('sha256').update(token).digest('hex');
    const user = await this.userRepo.findByValidResetToken(
      hashedToken,
      new Date(),
    );
    if (!user) {
      throw new BadRequestError('Invalid or expired reset token');
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    const used = await this.userRepo.clearResetTokenAndSetPassword(
      user.id,
      hashedToken,
      passwordHash,
    );
    if (!used) throw new BadRequestError('Invalid or expired reset token');

    return { message: 'Password updated successfully' };
  }
}
