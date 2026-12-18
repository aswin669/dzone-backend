import { AdminStatus, UserRole } from '@prisma/client';
import bcrypt from 'bcryptjs';
import request from 'supertest';

import { prisma } from '../../src/infrastructure/prisma';
import type { TestApp } from './build-app';
import { resetDatabase } from './db';

export interface AuthSession {
  accessToken: string;
  refreshToken: string;
  userId: string;
  email: string;
  roleId: string;
}

export async function setupAdminUser(app: TestApp): Promise<AuthSession> {
  await resetDatabase();

  const role = await prisma.adminRole.create({
    data: {
      name: 'Super Admin',
      description: 'Full access',
      permissions: ['all'],
    },
  });

  const email = 'admin@dzone.test';
  const password = 'AdminPassword123!';
  const passwordHash = await bcrypt.hash(password, 6);

  const admin = await prisma.adminUser.create({
    data: {
      name: 'Test Super Admin',
      email,
      passwordHash,
      roleId: role.id,
      status: AdminStatus.ACTIVE,
    },
  });

  const res = await request(app.server)
    .post('/api/admin/auth/login')
    .send({ email, password })
    .expect(200);

  return {
    accessToken: res.body.data.accessToken as string,
    refreshToken: res.body.data.refreshToken as string,
    userId: admin.id,
    email,
    roleId: role.id,
  };
}

export async function setupRegularUserToken(app: TestApp): Promise<string> {
  const email = 'customer@dzone.test';
  const passwordHash = await bcrypt.hash('UserPassword123!', 6);

  const user = await prisma.user.create({
    data: {
      email,
      name: 'Test Customer',
      passwordHash,
      role: UserRole.USER,
    },
  });

  return app.jwt.sign({
    sub: user.id,
    email: user.email,
    role: 'USER',
    type: 'USER',
  });
}

let customerSeq = 0;

/**
 * Authorization header for a fresh signed-in customer. D-Zone orders need
 * one; the other storefronts still take guest orders.
 */
export async function customerAuthHeader(app: TestApp): Promise<{ Authorization: string }> {
  customerSeq += 1;
  const user = await prisma.user.create({
    data: {
      email: `shopper-${customerSeq}-${Date.now()}@dzone.test`,
      name: 'Signed-in Shopper',
      passwordHash: await bcrypt.hash('UserPassword123!', 6),
      role: UserRole.USER,
    },
  });
  const token = app.jwt.sign({ sub: user.id, email: user.email, role: 'USER', type: 'USER' });
  return { Authorization: `Bearer ${token}` };
}
