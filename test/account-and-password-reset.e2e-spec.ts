import crypto from 'crypto';

import request from 'supertest';

import { prisma } from '../src/infrastructure/prisma';
import { type TestApp, buildTestApp, closeTestApp } from './helpers/build-app';
import { resetDatabase } from './helpers/db';

describe('Customer Account, Addresses & Password Reset API (E2E)', () => {
  let app: TestApp;

  beforeAll(async () => {
    app = await buildTestApp();
  });

  afterAll(async () => {
    await closeTestApp(app);
  });

  it('GET /api/account/me and /api/account/addresses should return 401 without token', async () => {
    await request(app.server).get('/api/account/me').expect(401);
    await request(app.server).get('/api/account/addresses').expect(401);
  });

  it('should read/update profile and manage saved addresses with default promotion', async () => {
    await resetDatabase();

    const regRes = await request(app.server)
      .post('/api/auth/register')
      .send({
        email: 'aarav@dzone.test',
        password: 'Password123!',
        name: 'Aarav',
      })
      .expect(201);
    const token = regRes.body.data.accessToken as string;

    const meRes = await request(app.server)
      .get('/api/account/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(meRes.body.data.email).toBe('aarav@dzone.test');

    const patchMe = await request(app.server)
      .patch('/api/account/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Aarav Sharma', phone: '+919876543210' })
      .expect(200);
    expect(patchMe.body.data.name).toBe('Aarav Sharma');
    expect(patchMe.body.data.phone).toBe('+919876543210');

    // First address becomes default automatically
    const addr1Res = await request(app.server)
      .post('/api/account/addresses')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Aarav Sharma',
        phone: '+919876543210',
        line1: 'Flat 402, Skyline Residency',
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: '560038',
      })
      .expect(201);
    expect(addr1Res.body.data.isDefault).toBe(true);
    const addr1Id = addr1Res.body.data.id as string;

    // Second address with isDefault: true switches default
    const addr2Res = await request(app.server)
      .post('/api/account/addresses')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Aarav Office',
        phone: '+919876543210',
        line1: '100 Feet Road, Indiranagar',
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: '560038',
        type: 'Work',
        isDefault: true,
      })
      .expect(201);
    expect(addr2Res.body.data.isDefault).toBe(true);
    const addr2Id = addr2Res.body.data.id as string;

    // Delete default address -> addr1 gets promoted back to default
    await request(app.server)
      .delete(`/api/account/addresses/${addr2Id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const listRes = await request(app.server)
      .get('/api/account/addresses')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(listRes.body.data).toHaveLength(1);
    expect(listRes.body.data[0].id).toBe(addr1Id);
    expect(listRes.body.data[0].isDefault).toBe(true);
  });

  it('should support forgot-password and reset-password flow', async () => {
    await resetDatabase();

    await request(app.server)
      .post('/api/auth/register')
      .send({
        email: 'reset@dzone.test',
        password: 'OldPassword123!',
        name: 'Reset User',
      })
      .expect(201);

    // Without a mail server the customer is told, instead of waiting for an email.
    await request(app.server)
      .post('/api/auth/forgot-password')
      .send({ email: 'reset@dzone.test' })
      .expect(503);
    const configured = jest.spyOn(app.di.emailService, 'isConfigured').mockReturnValue(true);

    // Spy on emailService.sendMail to capture raw token
    let sentText = '';
    const spy = jest
      .spyOn(app.di.emailService, 'sendMail')
      .mockImplementation(async (input) => {
        sentText = input.text ?? '';
      });

    await request(app.server)
      .post('/api/auth/forgot-password')
      .send({ email: 'reset@dzone.test' })
      .expect(200);

    expect(spy).toHaveBeenCalledTimes(1);
    const match = sentText.match(/token=([a-f0-9]+)/);
    expect(match).not.toBeNull();
    const rawToken = match![1];

    // Verify stored token is hashed
    const userRow = await prisma.user.findUnique({
      where: { email: 'reset@dzone.test' },
    });
    const expectedHash = crypto
      .createHash('sha256')
      .update(rawToken)
      .digest('hex');
    expect(userRow?.resetToken).toBe(expectedHash);

    await request(app.server)
      .post('/api/auth/reset-password')
      .send({ token: rawToken, newPassword: 'NewPassword123!' })
      .expect(200);

    // Login with new password succeeds; old password fails
    await request(app.server)
      .post('/api/auth/login')
      .send({ email: 'reset@dzone.test', password: 'OldPassword123!' })
      .expect(401);

    await request(app.server)
      .post('/api/auth/login')
      .send({ email: 'reset@dzone.test', password: 'NewPassword123!' })
      .expect(200);

    // Reusing token fails with 400
    await request(app.server)
      .post('/api/auth/reset-password')
      .send({ token: rawToken, newPassword: 'AnotherPassword123!' })
      .expect(400);

    spy.mockRestore();
    configured.mockRestore();
  });
});
