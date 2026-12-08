import request from 'supertest';

import { type TestApp, buildTestApp, closeTestApp } from './helpers/build-app';
import { setupAdminUser } from './helpers/test-users';

describe('Admin RBAC & Store Settings API (E2E)', () => {
  let app: TestApp;

  beforeAll(async () => {
    app = await buildTestApp();
  });

  afterAll(async () => {
    await closeTestApp(app);
  });

  it('GET /api/admin/auth/me should return 401 without token', async () => {
    await request(app.server).get('/api/admin/auth/me').expect(401);
  });

  it('should enforce RBAC roles/permissions for Super Admin vs Support Agent', async () => {
    const { accessToken: superToken } = await setupAdminUser(app);

    const meRes = await request(app.server)
      .get('/api/admin/auth/me')
      .set('Authorization', `Bearer ${superToken}`)
      .expect(200);
    expect(meRes.body.data.role.permissions).toContain('all');

    // Create Support Agent role with only "orders" permission
    const roleRes = await request(app.server)
      .post('/api/admin/roles')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        name: 'Support Agent',
        description: 'Can view and update orders',
        permissions: ['orders'],
      })
      .expect(201);
    const supportRoleId = roleRes.body.data.id as string;

    // Create Support Agent operator
    const opRes = await request(app.server)
      .post('/api/admin/users')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        name: 'Riya Support',
        email: 'riya@dzone.test',
        password: 'Password123!',
        roleId: supportRoleId,
      })
      .expect(201);
    expect(opRes.body.data.role.name).toBe('Support Agent');

    // Login as Support Agent
    const loginRes = await request(app.server)
      .post('/api/admin/auth/login')
      .send({ email: 'riya@dzone.test', password: 'Password123!' })
      .expect(200);
    const supportToken = loginRes.body.data.accessToken as string;

    // Support Agent CAN access orders
    await request(app.server)
      .get('/api/admin/orders')
      .set('Authorization', `Bearer ${supportToken}`)
      .expect(200);

    // Support Agent CANNOT access catalog or create admin users -> 403
    await request(app.server)
      .get('/api/admin/categories')
      .set('Authorization', `Bearer ${supportToken}`)
      .expect(403);

    await request(app.server)
      .get('/api/admin/users')
      .set('Authorization', `Bearer ${supportToken}`)
      .expect(403);
  });

  it('should upsert store settings and exclude sensitive fields from public /api/settings', async () => {
    const { accessToken } = await setupAdminUser(app);

    const upsertRes = await request(app.server)
      .put('/api/admin/settings/DREAM_MOTO')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        storeName: 'DREAM MOTO',
        tagline: 'Ride Beyond Limits',
        freeShippingThreshold: 999,
        standardShippingFee: 99,
        gstin: '29ABCDE1234F1Z5',
        gateways: { razorpay: true, cod: true },
        socialLinks: { instagram: 'https://instagram.com/dreammoto' },
      })
      .expect(200);

    expect(upsertRes.body.data.gstin).toBe('29ABCDE1234F1Z5');

    const adminRes = await request(app.server)
      .get('/api/admin/settings?store=dream-moto')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
    expect(adminRes.body.data.gateways.razorpay).toBe(true);

    const publicRes = await request(app.server)
      .get('/api/settings?store=DREAM_MOTO')
      .expect(200);
    expect(publicRes.body.data.storeName).toBe('DREAM MOTO');
    expect(publicRes.body.data.freeShippingThreshold).toBe(999);
    expect(publicRes.body.data.gstin).toBeUndefined();
    expect(publicRes.body.data.gateways).toBeUndefined();
  });
});
