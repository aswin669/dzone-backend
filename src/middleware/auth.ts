import type { FastifyReply, FastifyRequest } from 'fastify';

import type { SafeAdminUser } from '../domain/types/rbac';
import { ForbiddenError, UnauthorizedError } from '../utils/errors';
import { PERMISSION_CATALOG, hasPermission } from '../utils/permissions';
import type { StoreSlug } from '../utils/store';
import { normalizedStoreSchema } from '../utils/validation';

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

/** Tokens issued before customer sessions expired carry no `exp`. */
const LEGACY_TOKEN_MAX_AGE_S = 30 * 24 * 60 * 60;

/**
 * A customer's token alone is not enough: the account may have been blocked
 * or removed since it was issued. Admin tokens are checked by requireAdmin.
 */
async function assertCustomerActive(request: FastifyRequest): Promise<void> {
  const payload = request.user as JwtPayload & { exp?: number; iat?: number };
  if (payload.type === 'ADMIN') return;
  if (
    payload.exp === undefined &&
    (payload.iat ?? 0) < Date.now() / 1000 - LEGACY_TOKEN_MAX_AGE_S
  ) {
    throw new UnauthorizedError('Your session has ended. Please sign in again.');
  }
  const user = await request.server.di.userRepo.findById(payload.sub);
  if (!user) throw new UnauthorizedError('Your session has ended. Please sign in again.');
  if (user.status === 'BLOCKED') {
    throw new ForbiddenError('This account has been blocked. Please contact support.');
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
  await assertCustomerActive(request);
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
  await assertCustomerActive(request);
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
    if (hasPermission(permissions, permission)) {
      return;
    }
    const label = PERMISSION_CATALOG.find((p) => p.key === permission)?.label ?? permission;
    throw new ForbiddenError(`Your role does not allow this. It needs the right "${label}".`);
  };
}

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Module guard: `read` for GET/HEAD, `write` for everything else. Pass
 * `read: null` to let any admin read (e.g. settings the whole panel needs).
 */
export function requireAccess(access: { read: string | null; write: string }) {
  return async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    const needed = READ_METHODS.has(request.method) ? access.read : access.write;
    if (needed === null) return;
    await requirePermission(needed)(request, reply);
  };
}

/** Storefronts the current admin may manage; null means all. */
export function adminStoreScope(request: FastifyRequest): StoreSlug[] | null {
  const allowed = request.admin?.allowedStores ?? [];
  return allowed.length === 0 ? null : allowed;
}

declare module 'fastify' {
  interface FastifyContextConfig {
    /**
     * `body-only`: the route changes only the storefronts named in its body
     * (e.g. add/remove a storefront), so the record itself may be shared
     * with storefronts outside the admin's scope.
     */
    storeScope?: 'body-only';
  }
}

function normalizeStore(value: unknown): StoreSlug | undefined {
  const parsed = normalizedStoreSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

function storesNamedInBody(body: unknown): unknown[] {
  if (!body || typeof body !== 'object') return [];
  const record = body as Record<string, unknown>;
  const values: unknown[] = [];
  for (const key of ['store', 'stores', 'add', 'remove']) {
    const v = record[key];
    if (Array.isArray(v)) values.push(...v);
    else if (v !== undefined && v !== null) values.push(v);
  }
  return values;
}

/**
 * Keeps a brand-scoped admin (non-empty `allowedStores`) inside their
 * storefronts. Register after `requireAdmin` on routes whose data belongs to
 * storefronts.
 *
 * - `?store=` must be in scope. A list request without one is pinned to the
 *   admin's storefront when they have exactly one; with several it must name
 *   one (lists filter by a single storefront).
 * - Storefronts named in the body (`store`, `stores`, `add`, `remove`) must
 *   be in scope.
 * - With `loadRecordStores`, a request on `/:id` checks the record: reading
 *   needs one shared storefront; changing it needs all of its storefronts
 *   in scope, because a shared record's changes show on every storefront.
 *   Records on no storefront (drafts) are open to all admins.
 */
export function storeScopeGuard(options: {
  loadRecordStores?: (id: string) => Promise<StoreSlug[] | null>;
} = {}) {
  return async (request: FastifyRequest): Promise<void> => {
    const scope = adminStoreScope(request);
    if (!scope) return;

    const outside = (store: StoreSlug) => !scope.includes(store);

    for (const raw of storesNamedInBody(request.body)) {
      const store = normalizeStore(raw);
      if (store && outside(store)) {
        throw new ForbiddenError(`You do not manage the ${store} storefront`);
      }
    }

    const query = (request.query ?? {}) as Record<string, unknown>;
    const params = (request.params ?? {}) as Record<string, unknown>;
    const id = typeof params.id === 'string' ? params.id : undefined;

    if (params.store !== undefined) {
      const store = normalizeStore(params.store);
      if (store && outside(store)) {
        throw new ForbiddenError(`You do not manage the ${store} storefront`);
      }
      return;
    }

    if (query.store !== undefined && query.store !== '') {
      const store = normalizeStore(query.store);
      if (store && outside(store)) {
        throw new ForbiddenError(`You do not manage the ${store} storefront`);
      }
    } else if (!id && READ_METHODS.has(request.method)) {
      if (scope.length === 1) {
        query.store = scope[0];
        request.query = query;
      } else {
        throw new ForbiddenError(
          `Select a storefront (${scope.join(', ')}) for this list`,
        );
      }
    }

    if (id && options.loadRecordStores) {
      if (request.routeOptions.config?.storeScope === 'body-only') return;
      const recordStores = await options.loadRecordStores(id);
      if (!recordStores || recordStores.length === 0) return; // 404s later
      const allowed = READ_METHODS.has(request.method)
        ? recordStores.some((s) => !outside(s))
        : recordStores.every((s) => !outside(s));
      if (!allowed) {
        throw new ForbiddenError(
          READ_METHODS.has(request.method)
            ? 'This record belongs to a storefront you do not manage'
            : `This record is also on ${recordStores
                .filter(outside)
                .join(', ')}, which you do not manage`,
        );
      }
    }
  };
}
