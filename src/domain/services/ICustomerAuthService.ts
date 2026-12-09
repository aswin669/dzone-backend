import type { LoginResult, TokenPair } from './IAuthService';

export interface RegisterCustomerInput {
  email: string;
  password: string;
  name?: string | null;
}

export interface ICustomerAuthService {
  register(input: RegisterCustomerInput): Promise<LoginResult>;
  login(email: string, password: string): Promise<LoginResult>;
  refresh(refreshToken: string): Promise<TokenPair>;
  logout(refreshToken: string): Promise<{ message: string }>;
  forgotPassword(email: string): Promise<{ message: string }>;
  resetPassword(token: string, newPassword: string): Promise<{ message: string }>;
}
