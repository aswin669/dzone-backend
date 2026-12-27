import type { UserRole } from '../types/catalog';

export interface AuthUserInfo {
  id: string;
  email: string;
  name: string | null;
  phone?: string | null;
  role: UserRole;
}

export interface LoginResult {
  accessToken: string;
  refreshToken: string;
  user: AuthUserInfo;
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

export interface IAuthService {
  login(email: string, password: string): Promise<LoginResult>;
}
