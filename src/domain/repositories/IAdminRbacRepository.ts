import type {
  AdminRoleEntity,
  AdminStatus,
  AdminUserEntity,
  SafeAdminUser,
} from '../types/rbac';
import type { StoreSlug } from '../../utils/store';

export interface CreateAdminRoleData {
  name: string;
  description?: string | null;
  permissions: string[];
}

export interface UpdateAdminRoleData {
  name?: string;
  description?: string | null;
  permissions?: string[];
}

export interface CreateAdminUserData {
  name: string;
  email: string;
  passwordHash: string;
  avatar?: string | null;
  roleId: string;
  status?: AdminStatus;
  allowedStores?: StoreSlug[];
}

export interface UpdateAdminUserData {
  name?: string;
  avatar?: string | null;
  roleId?: string;
  status?: AdminStatus;
  allowedStores?: StoreSlug[];
}

export interface IAdminRbacRepository {
  // Roles
  findAllRoles(): Promise<AdminRoleEntity[]>;
  findRoleById(id: string): Promise<AdminRoleEntity | null>;
  findRoleByName(name: string): Promise<AdminRoleEntity | null>;
  createRole(data: CreateAdminRoleData): Promise<AdminRoleEntity>;
  updateRole(id: string, data: UpdateAdminRoleData): Promise<AdminRoleEntity>;

  // Admin Users
  findAllUsers(): Promise<SafeAdminUser[]>;
  findUserById(id: string): Promise<AdminUserEntity | null>;
  findUserByEmail(email: string): Promise<AdminUserEntity | null>;
  createUser(data: CreateAdminUserData): Promise<SafeAdminUser>;
  updateUser(id: string, data: UpdateAdminUserData): Promise<SafeAdminUser>;
  updateLastLogin(id: string): Promise<void>;
  deleteUser(id: string): Promise<void>;
}
