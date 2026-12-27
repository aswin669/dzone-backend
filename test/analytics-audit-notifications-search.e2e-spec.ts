import request from 'supertest';

import { type TestApp, buildTestApp, closeTestApp } from './helpers/build-app';
import { createCategoryViaApi, createProductViaApi } from './helpers/fixtures';
import { setupAdminUser, customerAuthHeader } from './helpers/test-users';

describe('Visitor Analytics, Dashboard, Audit Logs, Notifications & Global Search (E2E)', () => {
  let app: TestApp;

  beforeAll(async () => {
    app = await buildTestApp();
  });

  afterAll(async () => {
    await closeTestApp(app);
  });

  it('Admin endpoints should return 401 without token', async () => {
    await request(app.server).get('/api/admin/analytics/visitors').expect(401);
    await request(app.server).get('/api/admin/analytics/dashboard').expect(401);
    await request(app.server).get('/api/admin/audit-logs').expect(401);
    await request(app.server).get('/api/admin/login-history').expect(401);
    await request(app.server).get('/api/admin/notifications').expect(401);
    await request(app.server).get('/api/admin/search?q=helmet').expect(401);
  });

  it('should track visitor events and serve visitor analytics summary', async () => {
    const { accessToken } = await setupAdminUser(app);

    await request(app.server)
      .post('/api/analytics/track')
      .send({
        store: 'dream-moto',
        sessionId: 'sess_1',
        visitorId: 'vis_1',
        path: '/',
        title: 'Dream Moto Home',
        referrer: 'https://instagram.com',
        utmSource: 'instagram',
        deviceType: 'Mobile',
        durationSeconds: 45,
      })
      .expect(201);

    await request(app.server)
      .post('/api/analytics/track')
      .send({
        store: 'dream-moto',
        sessionId: 'sess_1',
        visitorId: 'vis_1',
        path: '/shop',
        title: 'Shop Gear',
        deviceType: 'Mobile',
        durationSeconds: 75,
      })
      .expect(201);

    const res = await request(app.server)
      .get('/api/admin/analytics/visitors?store=dream-moto&days=30')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    expect(res.body.data.pageViews).toBe(2);
    expect(res.body.data.uniqueVisitors).toBe(1);
    expect(res.body.data.sessions).toBe(1);
    expect(res.body.data.devices[0].type).toBe('Mobile');
  });

  it('should serve dashboard analytics, audit logs, login history, notifications, and global search', async () => {
    const { accessToken } = await setupAdminUser(app);

    // Trigger a failed login attempt for login-history coverage
    await request(app.server)
      .post('/api/admin/auth/login')
      .send({ email: 'admin@dzone.test', password: 'WrongPassword!' })
      .expect(401);

    const cat = await createCategoryViaApi(app, accessToken, {
      store: 'dream-moto',
      name: 'Helmets',
      slug: 'helmets',
    });
    const product = await createProductViaApi(app, accessToken, cat.id, {
      store: 'dream-moto',
      name: 'Carbon Pro Helmet',
      price: 2000,
      stock: 10,
    });

    // Place an order -> triggers notification + dashboard sales
    await request(app.server)
      .post('/api/orders')
      .set(await customerAuthHeader(app))
      .send({
        customerName: 'Aarav Rider',
        customerEmail: 'aarav@dzone.test',
        customerPhone: '+919876543210',
        shippingAddress: {
          line1: '12 MG Road',
          city: 'Bengaluru',
          state: 'KA',
          postalCode: '560001',
          country: 'India',
        },
        // A confirmed sale: unpaid ONLINE orders don't count until paid.
        paymentMethod: 'COD',
        items: [{ productId: product.id, qty: 2 }],
      })
      .expect(201);

    // Dashboard API
    const dashRes = await request(app.server)
      .get('/api/admin/analytics/dashboard?store=dream-moto&range=daily&days=30')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
    expect(dashRes.body.data.kpis.totalRevenue).toBe(4000);
    expect(dashRes.body.data.topProducts).toHaveLength(1);
    expect(dashRes.body.data.categoryBreakdown).toHaveLength(1);

    // Audit Logs (recorded from category & product creation)
    const auditRes = await request(app.server)
      .get('/api/admin/audit-logs?page=1&limit=20')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
    expect(auditRes.body.data.items.length).toBeGreaterThanOrEqual(2);

    // Login History (1 SUCCESS + 1 FAILED)
    const loginHistRes = await request(app.server)
      .get('/api/admin/login-history?page=1&limit=20')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
    expect(loginHistRes.body.data.items.length).toBeGreaterThanOrEqual(2);

    // Notifications Bell
    const notifRes = await request(app.server)
      .get('/api/admin/notifications?store=dream-moto')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
    expect(notifRes.body.data.unreadCount).toBeGreaterThanOrEqual(1);
    const notifId = notifRes.body.data.items[0].id as string;

    await request(app.server)
      .patch(`/api/admin/notifications/${notifId}/read`)
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    await request(app.server)
      .post('/api/admin/notifications/read-all')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ store: 'dream-moto' })
      .expect(200);

    // Global Search
    const searchRes = await request(app.server)
      .get('/api/admin/search?q=Carbon&store=dream-moto')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
    expect(searchRes.body.data.products).toHaveLength(1);
  });
});
