import type { UserRole } from '../types/catalog';

export interface AuthUserInfo {
  id: string;
  email: string;
  name: string | null;
  role: UserRole;
}

export interface LoginResult {
  accessToken: string;
  user: AuthUserInfo;
}

export interface IAuthService {
  login(email: string, password: string): Promise<LoginResult>;
}
