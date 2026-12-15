import type { StoreSlug } from '../../utils/store';
import type {
  CreateAdminRoleData,
  UpdateAdminRoleData,
  UpdateAdminUserData,
} from '../repositories/IAdminRbacRepository';
import type {
  AdminLoginResult,
  AdminRoleEntity,
  AdminStatus,
  AdminTokenPair,
  SafeAdminUser,
} from '../types/rbac';

export interface CreateAdminOperatorInput {
  name: string;
  email: string;
  password: string;
  avatar?: string | null;
  roleId: string;
  status?: AdminStatus;
  /** Empty or omitted = all storefronts. */
  allowedStores?: StoreSlug[];
}

export interface LoginRequestMeta {
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface IAdminRbacService {
  login(
    email: string,
    password: string,
    meta?: LoginRequestMeta,
  ): Promise<AdminLoginResult>;
  refresh(refreshToken: string): Promise<AdminTokenPair>;
  logout(refreshToken: string): Promise<{ message: string }>;
  getMe(adminId: string): Promise<SafeAdminUser>;
  listRoles(): Promise<AdminRoleEntity[]>;
  createRole(input: CreateAdminRoleData): Promise<AdminRoleEntity>;
  updateRole(id: string, input: UpdateAdminRoleData): Promise<AdminRoleEntity>;
  listUsers(): Promise<SafeAdminUser[]>;
  createUser(input: CreateAdminOperatorInput): Promise<SafeAdminUser>;
  updateUser(id: string, input: UpdateAdminUserData): Promise<SafeAdminUser>;
  deleteUser(id: string, actingAdminId: string): Promise<void>;
}
