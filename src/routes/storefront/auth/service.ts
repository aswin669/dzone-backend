import crypto from 'crypto';

import bcrypt from 'bcryptjs';

import type { IUserRepository, UserEntity } from '../../../domain/repositories/IUserRepository';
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
  ForbiddenError,
  NotFoundError,
  ServiceUnavailableError,
  UnauthorizedError,
} from '../../../utils/errors';
import type { EmailOutbox } from '../../../services/email/EmailOutbox';
import { firstName, noticeEmail } from '../../../services/email/shopTemplates';
import {
  generateRefreshToken,
  hashRefreshToken,
} from '../../../utils/refreshToken';
import { runTransaction } from '../../../utils/transaction';

const sha256 = (v: string) => crypto.createHash('sha256').update(v).digest('hex');

export const BLOCKED_MESSAGE = 'This account has been blocked. Please contact support.';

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
    private readonly outbox?: Pick<EmailOutbox, 'send'>,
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
        { email, name: input.name ?? null, phone: input.phone ?? null, passwordHash, role: 'USER' },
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

    if (this.emailService.isConfigured()) {
      void this.emailVerification(user).catch(() => {});
    }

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
        phone: user.phone,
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
    // Only after the password: a stranger must not learn who is blocked.
    if (user.status === 'BLOCKED') throw new ForbiddenError(BLOCKED_MESSAGE);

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
        phone: user.phone,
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

    if (user.status === 'BLOCKED') throw new UnauthorizedError(BLOCKED_MESSAGE);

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
    // Said for every address alike, so it gives away nothing about the account.
    if (!this.emailService.isConfigured()) {
      throw new ServiceUnavailableError(
        'We cannot send password reset emails right now. Please contact support.',
      );
    }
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
      const resetUrl = `${base}/reset-password#token=${rawToken}`;

      // Sent directly, not through the outbox: that would store the link in the database.
      try {
        await this.emailService.sendMail({
          to: user.email,
          ...noticeEmail({
            store: null,
            subject: 'Reset your D-Zone password',
            heading: 'Choose a new password',
            text: [
              `Hi ${firstName(user.name)}, we were asked to reset the password of your account. The link works for 30 minutes and only once.`,
            ],
            cta: { label: 'Choose a new password', url: resetUrl },
            footer: 'If you did not ask for this, ignore this email. Your password stays the same.',
          }),
        });
      } catch (err) {
        console.error('Password reset email failed:', err instanceof Error ? err.message : err);
        throw new ServiceUnavailableError(
          'We could not send the reset email just now. Please try again in a few minutes.',
        );
      }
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

    await this.refreshTokenRepo.revokeAllForUser(user.id);

    return { message: 'Password updated successfully' };
  }

  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
  ): Promise<TokenPair> {
    const user = await this.userRepo.findById(userId);
    if (!user) throw new NotFoundError('User not found');
    if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
      throw new BadRequestError('Your current password is not correct');
    }
    if (currentPassword === newPassword) {
      throw new BadRequestError('Choose a password you are not using now');
    }
    await this.userRepo.setPassword(user.id, await bcrypt.hash(newPassword, 10));
    await this.refreshTokenRepo.revokeAllForUser(user.id);

    const { rawToken, tokenHash, expiresAt } = generateRefreshToken();
    await this.refreshTokenRepo.create({ tokenHash, userId: user.id, expiresAt });
    return {
      accessToken: this.signJwt({ sub: user.id, email: user.email, role: user.role }),
      refreshToken: rawToken,
    };
  }

  async sendVerification(userId: string): Promise<{ message: string }> {
    const user = await this.userRepo.findById(userId);
    if (!user) throw new NotFoundError('User not found');
    if (user.emailVerifiedAt) return { message: 'Your email is already verified.' };
    if (!this.emailService.isConfigured()) {
      throw new ServiceUnavailableError('We cannot send emails right now. Please try again later.');
    }
    await this.emailVerification(user);
    return { message: `We sent a verification link to ${user.email}.` };
  }

  async verifyEmail(token: string): Promise<{ message: string }> {
    if (!(await this.userRepo.verifyEmail(sha256(token), new Date()))) {
      throw new BadRequestError('This verification link has expired or was already used');
    }
    return { message: 'Your email is verified. Thank you!' };
  }

  private async emailVerification(user: Pick<UserEntity, 'id' | 'email' | 'name'>): Promise<void> {
    const raw = crypto.randomBytes(32).toString('hex');
    await this.userRepo.setVerifyToken(user.id, sha256(raw), new Date(Date.now() + 48 * 60 * 60 * 1000));
    await this.outbox?.send({
      to: user.email,
      template: 'verify_email',
      email: noticeEmail({
        store: null,
        subject: 'Verify your email for D-Zone',
        heading: `Welcome, ${firstName(user.name)}!`,
        text: ['Please confirm this email address so your order updates reach you. The link works for 48 hours.'],
        cta: { label: 'Verify email', url: `${this.frontendUrl.replace(/\/+$/, '')}/verify-email#token=${raw}` },
        footer: 'You are receiving this because an account was created with this address. If it was not you, ignore this email.',
      }),
      refType: 'user',
      refId: user.id,
    });
  }
}
