import type { FastifyReply, FastifyRequest } from 'fastify';

import type { SafeAdminUser } from '../domain/types/rbac';
import { ForbiddenError, UnauthorizedError } from '../utils/errors';

export interface JwtPayload {
  sub: string;
  email: string;
  role: string;
  type?: 'ADMIN' | 'USER';
}

declare module 'fastify' {
  interface FastifyRequest {
    admin?: SafeAdminUser;
  }
}

export async function requireAuth(
  request: FastifyRequest,
  _reply: FastifyReply,
): Promise<void> {
  try {
    await request.jwtVerify<JwtPayload>();
  } catch {
    throw new UnauthorizedError('Missing or invalid authorization token');
  }
}

export async function optionalAuth(
  request: FastifyRequest,
  _reply: FastifyReply,
): Promise<void> {
  const authHeader = request.headers.authorization;
  if (!authHeader) return;

  try {
    await request.jwtVerify<JwtPayload>();
  } catch {
    throw new UnauthorizedError('Invalid authorization token');
  }
}

export async function requireAdmin(
  request: FastifyRequest,
  _reply: FastifyReply,
): Promise<void> {
  await requireAuth(request, _reply);

  const payload = request.user as JwtPayload | undefined;
  if (!payload || payload.type !== 'ADMIN') {
    throw new ForbiddenError('Admin access required');
  }

  const admin = await request.server.di.adminRbacRepo.findUserById(payload.sub);
  if (!admin || admin.status !== 'ACTIVE') {
    throw new ForbiddenError('Admin account inactive or not found');
  }

  const { passwordHash: _passwordHash, ...safeAdmin } = admin;
  request.admin = safeAdmin;
}

export function requirePermission(permission: string) {
  return async (
    request: FastifyRequest,
    _reply: FastifyReply,
  ): Promise<void> => {
    const permissions = request.admin?.role?.permissions ?? [];
    if (permissions.includes('all') || permissions.includes(permission)) {
      return;
    }
    throw new ForbiddenError(`Missing permission: ${permission}`);
  };
}
