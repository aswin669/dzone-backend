export interface RefreshTokenEntity {
  id: string;
  tokenHash: string;
  userId: string | null;
  adminUserId: string | null;
  expiresAt: Date;
  revokedAt: Date | null;
  createdAt: Date;
}

export interface CreateRefreshTokenData {
  tokenHash: string;
  userId?: string | null;
  adminUserId?: string | null;
  expiresAt: Date;
}

export interface IRefreshTokenRepository {
  create(data: CreateRefreshTokenData): Promise<RefreshTokenEntity>;
  findByHash(tokenHash: string): Promise<RefreshTokenEntity | null>;
  revoke(id: string): Promise<void>;
}
