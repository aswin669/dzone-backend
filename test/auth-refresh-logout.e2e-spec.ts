import request from 'supertest';

import { type TestApp, buildTestApp, closeTestApp } from './helpers/build-app';
import { setupAdminUser, setupRegularUserToken } from './helpers/test-users';

describe('Auth Refresh & Logout API (E2E)', () => {
  let app: TestApp;

  beforeAll(async () => {
    app = await buildTestApp();
  });

  afterAll(async () => {
    await closeTestApp(app);
  });

  describe('Admin refresh & logout', () => {
    it('login should return a refresh token', async () => {
      const session = await setupAdminUser(app);
      expect(session.refreshToken).toBeTruthy();
      expect(session.accessToken).toBeTruthy();
    });

    it('POST /api/admin/auth/refresh should rotate the token pair', async () => {
      const session = await setupAdminUser(app);

      const res = await request(app.server)
        .post('/api/admin/auth/refresh')
        .send({ refreshToken: session.refreshToken })
        .expect(200);

      expect(res.body.data.accessToken).toBeTruthy();
      expect(res.body.data.refreshToken).toBeTruthy();
      expect(res.body.data.refreshToken).not.toBe(session.refreshToken);

      const meRes = await request(app.server)
        .get('/api/admin/auth/me')
        .set('Authorization', `Bearer ${res.body.data.accessToken}`)
        .expect(200);
      expect(meRes.body.data.email).toBe(session.email);
    });

    it('POST /api/admin/auth/refresh should reject a reused (rotated) token', async () => {
      const session = await setupAdminUser(app);

      await request(app.server)
        .post('/api/admin/auth/refresh')
        .send({ refreshToken: session.refreshToken })
        .expect(200);

      await request(app.server)
        .post('/api/admin/auth/refresh')
        .send({ refreshToken: session.refreshToken })
        .expect(401);
    });

    it('POST /api/admin/auth/logout should revoke the refresh token', async () => {
      const session = await setupAdminUser(app);

      const logoutRes = await request(app.server)
        .post('/api/admin/auth/logout')
        .send({ refreshToken: session.refreshToken })
        .expect(200);
      expect(logoutRes.body.data.message).toBe('Logged out successfully');

      await request(app.server)
        .post('/api/admin/auth/refresh')
        .send({ refreshToken: session.refreshToken })
        .expect(401);

      await request(app.server)
        .post('/api/admin/auth/logout')
        .send({ refreshToken: session.refreshToken })
        .expect(200);
    });

    it('POST /api/admin/auth/refresh should reject invalid or missing tokens', async () => {
      await setupAdminUser(app);

      await request(app.server)
        .post('/api/admin/auth/refresh')
        .send({ refreshToken: 'not-a-real-token' })
        .expect(401);

      await request(app.server)
        .post('/api/admin/auth/refresh')
        .send({})
        .expect(400);

      await request(app.server)
        .post('/api/admin/auth/logout')
        .send({})
        .expect(400);
    });
  });

  describe('Customer refresh & logout', () => {
    it('register should return a refresh token that can be refreshed', async () => {
      const regRes = await request(app.server)
        .post('/api/auth/register')
        .send({
          email: 'refresh-customer@dzone.test',
          password: 'Password123!',
          name: 'Refresh Customer',
        })
        .expect(201);

      const refreshToken = regRes.body.data.refreshToken as string;
      expect(refreshToken).toBeTruthy();

      const refreshRes = await request(app.server)
        .post('/api/auth/refresh')
        .send({ refreshToken })
        .expect(200);
      expect(refreshRes.body.data.accessToken).toBeTruthy();
      expect(refreshRes.body.data.refreshToken).not.toBe(refreshToken);

      const meRes = await request(app.server)
        .get('/api/account/me')
        .set('Authorization', `Bearer ${refreshRes.body.data.accessToken}`)
        .expect(200);
      expect(meRes.body.data.email).toBe('refresh-customer@dzone.test');

      await request(app.server)
        .post('/api/auth/refresh')
        .send({ refreshToken })
        .expect(401);
    });

    it('login should return a refresh token that logout revokes', async () => {
      await request(app.server)
        .post('/api/auth/register')
        .send({
          email: 'logout-customer@dzone.test',
          password: 'Password123!',
          name: 'Logout Customer',
        })
        .expect(201);

      const loginRes = await request(app.server)
        .post('/api/auth/login')
        .send({
          email: 'logout-customer@dzone.test',
          password: 'Password123!',
        })
        .expect(200);

      const refreshToken = loginRes.body.data.refreshToken as string;
      expect(refreshToken).toBeTruthy();

      const logoutRes = await request(app.server)
        .post('/api/auth/logout')
        .send({ refreshToken })
        .expect(200);
      expect(logoutRes.body.data.message).toBe('Logged out successfully');

      await request(app.server)
        .post('/api/auth/refresh')
        .send({ refreshToken })
        .expect(401);
    });

    it('POST /api/auth/refresh should reject invalid or missing tokens', async () => {
      await request(app.server)
        .post('/api/auth/refresh')
        .send({ refreshToken: 'not-a-real-token' })
        .expect(401);

      await request(app.server)
        .post('/api/auth/refresh')
        .send({})
        .expect(400);

      await request(app.server)
        .post('/api/auth/logout')
        .send({})
        .expect(400);
    });

    it('a customer access token from setupRegularUserToken should not be usable as a refresh token', async () => {
      const accessToken = await setupRegularUserToken(app);

      await request(app.server)
        .post('/api/auth/refresh')
        .send({ refreshToken: accessToken })
        .expect(401);
    });
  });
});
