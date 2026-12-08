import crypto from 'crypto';

import bcrypt from 'bcryptjs';

import type { IUserRepository } from '../../../domain/repositories/IUserRepository';
import type { LoginResult } from '../../../domain/services/IAuthService';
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

export class CustomerAuthService implements ICustomerAuthService {
  constructor(
    private readonly userRepo: IUserRepository,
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
    const user = await this.userRepo.create({
      email,
      name: input.name ?? null,
      passwordHash,
      role: 'USER',
    });

    const accessToken = this.signJwt({
      sub: user.id,
      email: user.email,
      role: user.role,
    });

    return {
      accessToken,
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

    return {
      accessToken,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
      },
    };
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
    await this.userRepo.clearResetTokenAndSetPassword(user.id, passwordHash);

    return { message: 'Password updated successfully' };
  }
}
