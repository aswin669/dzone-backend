import type { LoginResult } from './IAuthService';

export interface RegisterCustomerInput {
  email: string;
  password: string;
  name?: string | null;
}

export interface ICustomerAuthService {
  register(input: RegisterCustomerInput): Promise<LoginResult>;
  login(email: string, password: string): Promise<LoginResult>;
  forgotPassword(email: string): Promise<{ message: string }>;
  resetPassword(token: string, newPassword: string): Promise<{ message: string }>;
}
