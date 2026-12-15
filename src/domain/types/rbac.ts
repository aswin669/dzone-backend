import type { StoreSlug } from '../../utils/store';

export type AdminStatus = 'ACTIVE' | 'INACTIVE';

export interface AdminRoleEntity {
  id: string;
  name: string;
  description: string | null;
  permissions: string[];
  userCount?: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface AdminUserEntity {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  avatar: string | null;
  roleId: string;
  role: AdminRoleEntity;
  status: AdminStatus;
  /** Storefronts this admin may manage; empty means all. */
  allowedStores: StoreSlug[];
  lastLogin: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type SafeAdminUser = Omit<AdminUserEntity, 'passwordHash'>;

export interface AdminLoginResult {
  accessToken: string;
  refreshToken: string;
  admin: SafeAdminUser;
}

export interface AdminTokenPair {
  accessToken: string;
  refreshToken: string;
}
