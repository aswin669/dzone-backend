import bcrypt from 'bcryptjs';

import type {
  CreateAdminRoleData,
  IAdminRbacRepository,
  UpdateAdminRoleData,
  UpdateAdminUserData,
} from '../../../domain/repositories/IAdminRbacRepository';
import type { IAuditAndOperationsRepository } from '../../../domain/repositories/IAuditRepository';
import type { IRefreshTokenRepository } from '../../../domain/repositories/IRefreshTokenRepository';
import type {
  CreateAdminOperatorInput,
  IAdminRbacService,
  LoginRequestMeta,
} from '../../../domain/services/IAdminRbacService';
import type {
  AdminLoginResult,
  AdminRoleEntity,
  AdminTokenPair,
  SafeAdminUser,
} from '../../../domain/types/rbac';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '../../../utils/errors';
import {
  generateRefreshToken,
  hashRefreshToken,
} from '../../../utils/refreshToken';
import { runTransaction } from '../../../utils/transaction';

export class AdminRbacService implements IAdminRbacService {
  constructor(
    private readonly rbacRepo: IAdminRbacRepository,
    private readonly signJwt: (payload: {
      sub: string;
      email: string;
      role: string;
      type: 'ADMIN';
    }) => string,
    private readonly refreshTokenRepo: IRefreshTokenRepository,
    private readonly auditRepo?: IAuditAndOperationsRepository,
  ) {}

  async login(
    email: string,
    password: string,
    meta?: LoginRequestMeta,
  ): Promise<AdminLoginResult> {
    const normalizedEmail = email.trim().toLowerCase();
    const admin = await this.rbacRepo.findUserByEmail(normalizedEmail);
    if (!admin) {
      await this.auditRepo
        ?.recordLoginAttempt({
          email: normalizedEmail,
          status: 'FAILED',
          ipAddress: meta?.ipAddress ?? null,
          userAgent: meta?.userAgent ?? null,
          failureReason: 'Account not found',
        })
        .catch(() => {});
      throw new UnauthorizedError('Invalid credentials');
    }

    const matches = await bcrypt.compare(password, admin.passwordHash);
    if (!matches) {
      await this.auditRepo
        ?.recordLoginAttempt({
          email: normalizedEmail,
          adminUserId: admin.id,
          role: admin.role.name,
          status: 'FAILED',
          ipAddress: meta?.ipAddress ?? null,
          userAgent: meta?.userAgent ?? null,
          failureReason: 'Invalid password',
        })
        .catch(() => {});
      throw new UnauthorizedError('Invalid credentials');
    }

    if (admin.status !== 'ACTIVE') {
      await this.auditRepo
        ?.recordLoginAttempt({
          email: normalizedEmail,
          adminUserId: admin.id,
          role: admin.role.name,
          status: 'FAILED',
          ipAddress: meta?.ipAddress ?? null,
          userAgent: meta?.userAgent ?? null,
          failureReason: 'Account is inactive',
        })
        .catch(() => {});
      throw new ForbiddenError('Account is inactive');
    }

    await this.rbacRepo.updateLastLogin(admin.id);
    await this.auditRepo
      ?.recordLoginAttempt({
        email: normalizedEmail,
        adminUserId: admin.id,
        role: admin.role.name,
        status: 'SUCCESS',
        ipAddress: meta?.ipAddress ?? null,
        userAgent: meta?.userAgent ?? null,
      })
      .catch(() => {});

    const accessToken = this.signJwt({
      sub: admin.id,
      email: admin.email,
      role: admin.role.name,
      type: 'ADMIN',
    });

    const { rawToken, tokenHash, expiresAt } = generateRefreshToken();
    await this.refreshTokenRepo.create({
      tokenHash,
      adminUserId: admin.id,
      expiresAt,
    });

    const { passwordHash: _passwordHash, ...safeAdmin } = admin;
    return {
      accessToken,
      refreshToken: rawToken,
      admin: safeAdmin,
    };
  }

  async refresh(refreshToken: string): Promise<AdminTokenPair> {
    const stored = await this.refreshTokenRepo.findByHash(
      hashRefreshToken(refreshToken),
    );
    if (
      !stored ||
      !stored.adminUserId ||
      stored.revokedAt !== null ||
      stored.expiresAt <= new Date()
    ) {
      throw new UnauthorizedError('Invalid or expired refresh token');
    }

    const admin = await this.rbacRepo.findUserById(stored.adminUserId);
    if (!admin || admin.status !== 'ACTIVE') {
      throw new UnauthorizedError('Invalid or expired refresh token');
    }

    // Both or neither: a failure between the two would sign the person out.
    const { rawToken, tokenHash, expiresAt } = generateRefreshToken();
    await runTransaction(async (tx) => {
      if (!(await this.refreshTokenRepo.revoke(stored.id, tx))) {
        // Another request used this token a moment ago.
        throw new UnauthorizedError('Invalid or expired refresh token');
      }
      await this.refreshTokenRepo.create({ tokenHash, adminUserId: admin.id, expiresAt }, tx);
    });

    const accessToken = this.signJwt({
      sub: admin.id,
      email: admin.email,
      role: admin.role.name,
      type: 'ADMIN',
    });

    return { accessToken, refreshToken: rawToken };
  }

  async logout(refreshToken: string): Promise<{ message: string }> {
    const stored = await this.refreshTokenRepo.findByHash(
      hashRefreshToken(refreshToken),
    );
    if (stored && stored.adminUserId && !stored.revokedAt) {
      await this.refreshTokenRepo.revoke(stored.id);
    }
    return { message: 'Logged out successfully' };
  }

  async getMe(adminId: string): Promise<SafeAdminUser> {
    const admin = await this.rbacRepo.findUserById(adminId);
    if (!admin) {
      throw new NotFoundError('Admin user not found');
    }
    const { passwordHash: _passwordHash, ...safeAdmin } = admin;
    return safeAdmin;
  }

  async listRoles(): Promise<AdminRoleEntity[]> {
    return this.rbacRepo.findAllRoles();
  }

  async createRole(input: CreateAdminRoleData): Promise<AdminRoleEntity> {
    const existing = await this.rbacRepo.findRoleByName(input.name);
    if (existing) {
      throw new ConflictError(`Role "${input.name}" already exists`);
    }
    return this.rbacRepo.createRole(input);
  }

  async updateRole(
    id: string,
    input: UpdateAdminRoleData,
  ): Promise<AdminRoleEntity> {
    const existing = await this.rbacRepo.findRoleById(id);
    if (!existing) {
      throw new NotFoundError('Role not found');
    }
    if (input.name && input.name !== existing.name) {
      const dup = await this.rbacRepo.findRoleByName(input.name);
      if (dup && dup.id !== id) {
        throw new ConflictError(`Role "${input.name}" already exists`);
      }
    }
    return this.rbacRepo.updateRole(id, input);
  }

  async listUsers(): Promise<SafeAdminUser[]> {
    return this.rbacRepo.findAllUsers();
  }

  async createUser(input: CreateAdminOperatorInput): Promise<SafeAdminUser> {
    const email = input.email.trim().toLowerCase();
    const existing = await this.rbacRepo.findUserByEmail(email);
    if (existing) {
      throw new ConflictError('Admin email already exists');
    }

    const role = await this.rbacRepo.findRoleById(input.roleId);
    if (!role) {
      throw new NotFoundError('Admin role not found');
    }

    const passwordHash = await bcrypt.hash(input.password, 10);
    return this.rbacRepo.createUser({
      name: input.name,
      email,
      passwordHash,
      avatar: input.avatar ?? null,
      roleId: input.roleId,
      status: input.status ?? 'ACTIVE',
      allowedStores: input.allowedStores ?? [],
    });
  }

  async updateUser(
    id: string,
    input: UpdateAdminUserData,
  ): Promise<SafeAdminUser> {
    const existing = await this.rbacRepo.findUserById(id);
    if (!existing) {
      throw new NotFoundError('Admin user not found');
    }

    if (input.roleId) {
      const role = await this.rbacRepo.findRoleById(input.roleId);
      if (!role) {
        throw new NotFoundError('Admin role not found');
      }
    }

    return this.rbacRepo.updateUser(id, input);
  }

  async deleteUser(id: string, actingAdminId: string): Promise<void> {
    if (id === actingAdminId) {
      throw new BadRequestError('Cannot delete your own admin account');
    }
    const existing = await this.rbacRepo.findUserById(id);
    if (!existing) {
      throw new NotFoundError('Admin user not found');
    }
    await this.rbacRepo.deleteUser(id);
  }
}
