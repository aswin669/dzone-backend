import type { PrismaTransactionClient } from '../../utils/transaction';
import type { CustomerProfile } from '../types/account';
import type { UserRole } from '../types/catalog';

export interface UserEntity {
  id: string;
  email: string;
  name: string | null;
  phone: string | null;
  avatar: string | null;
  passwordHash: string;
  role: UserRole;
  status: 'ACTIVE' | 'BLOCKED';
  emailVerifiedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateUserData {
  email: string;
  name?: string | null;
  phone?: string | null;
  passwordHash: string;
  role?: UserRole;
}

export interface UpdateUserProfileData {
  name?: string;
  phone?: string | null;
  avatar?: string | null;
}

export interface IUserRepository {
  findByEmail(email: string): Promise<UserEntity | null>;
  findById(id: string): Promise<UserEntity | null>;
  findProfileById(id: string): Promise<CustomerProfile | null>;
  create(
    data: CreateUserData,
    tx?: PrismaTransactionClient,
  ): Promise<UserEntity>;
  updateProfile(
    id: string,
    data: UpdateUserProfileData,
  ): Promise<CustomerProfile>;
  setResetToken(
    id: string,
    hashedToken: string,
    expiresAt: Date,
  ): Promise<void>;
  findByValidResetToken(
    hashedToken: string,
    now: Date,
  ): Promise<UserEntity | null>;
  /** Uses up the reset token. False when it was used or replaced meanwhile. */
  clearResetTokenAndSetPassword(
    id: string,
    hashedToken: string,
    passwordHash: string,
  ): Promise<boolean>;
  setPassword(id: string, passwordHash: string): Promise<void>;
  setVerifyToken(id: string, hashedToken: string, expiresAt: Date): Promise<void>;
  /** Marks the email verified. False when the token is unknown, used or expired. */
  verifyEmail(hashedToken: string, now: Date): Promise<boolean>;
}
