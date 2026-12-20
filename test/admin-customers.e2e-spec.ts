import request from 'supertest';

import { type TestApp, buildTestApp, closeTestApp } from './helpers/build-app';
import { createCategoryViaApi, createProductViaApi } from './helpers/fixtures';
import { setupAdminUser } from './helpers/test-users';

describe('Admin Customers Directory API (E2E)', () => {
  let app: TestApp;

  beforeAll(async () => {
    app = await buildTestApp();
  });

  afterAll(async () => {
    await closeTestApp(app);
  });

  it('GET /api/admin/customers should return 401 without token', async () => {
    await request(app.server).get('/api/admin/customers').expect(401);
  });

  it('GET /api/admin/customers should return 403 without customers permission', async () => {
    const { accessToken: superToken } = await setupAdminUser(app);

    const roleRes = await request(app.server)
      .post('/api/admin/roles')
      .set('Authorization', `Bearer ${superToken}`)
      .send({ name: 'Catalog Only', permissions: ['catalog'] })
      .expect(201);

    await request(app.server)
      .post('/api/admin/users')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        name: 'Catalog Staff',
        email: 'cat@dzone.test',
        password: 'Password123!',
        roleId: roleRes.body.data.id,
      })
      .expect(201);

    const loginRes = await request(app.server)
      .post('/api/admin/auth/login')
      .send({ email: 'cat@dzone.test', password: 'Password123!' })
      .expect(200);

    await request(app.server)
      .get('/api/admin/customers')
      .set('Authorization', `Bearer ${loginRes.body.data.accessToken}`)
      .expect(403);
  });

  it('should list customers with aggregated stats, get detail, and update status/tag/notes', async () => {
    const { accessToken: adminToken } = await setupAdminUser(app);
    const cat = await createCategoryViaApi(app, adminToken, {
      store: 'dream-moto',
    });
    const product = await createProductViaApi(app, adminToken, cat.id, {
      store: 'dream-moto',
      price: 1200,
      stock: 10,
    });

    const regRes = await request(app.server)
      .post('/api/auth/register')
      .send({
        email: 'arjun@dzone.test',
        password: 'Password123!',
        name: 'Arjun Rider',
      })
      .expect(201);
    const customerToken = regRes.body.data.accessToken as string;
    const customerId = regRes.body.data.user.id as string;

    await request(app.server)
      .post('/api/account/addresses')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        name: 'Arjun Rider',
        phone: '+919876543210',
        line1: '12 Church St',
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: '560001',
      })
      .expect(201);

    await request(app.server)
      .post('/api/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        customerName: 'Arjun Rider',
        customerEmail: 'arjun@dzone.test',
        customerPhone: '+919876543210',
        shippingAddress: {
          line1: '12 Church St',
          city: 'Bengaluru',
          state: 'Karnataka',
          postalCode: '560001',
          country: 'India',
        },
        // A confirmed sale: unpaid ONLINE orders don't count until paid.
        paymentMethod: 'COD',
        items: [{ productId: product.id, qty: 2 }],
      })
      .expect(201);

    const listRes = await request(app.server)
      .get('/api/admin/customers?store=dream-moto&search=arjun')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    expect(listRes.body.data).toHaveLength(1);
    expect(listRes.body.data[0].ordersCount).toBe(1);
    expect(listRes.body.data[0].totalSpent).toBe(2400);
    expect(listRes.body.data[0].city).toBe('Bengaluru');

    const detailRes = await request(app.server)
      .get(`/api/admin/customers/${customerId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(detailRes.body.data.addresses).toHaveLength(1);
    expect(detailRes.body.data.orders).toHaveLength(1);

    const patchRes = await request(app.server)
      .patch(`/api/admin/customers/${customerId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        status: 'ACTIVE',
        tag: 'VIP Rider',
        notes: 'Frequent touring gear buyer',
      })
      .expect(200);
    expect(patchRes.body.data.tag).toBe('VIP Rider');
    expect(patchRes.body.data.notes).toBe('Frequent touring gear buyer');
  });

  it('GET /api/admin/customers/:id should return 404 for unknown customer', async () => {
    const { accessToken } = await setupAdminUser(app);
    await request(app.server)
      .get('/api/admin/customers/cm4x9missing00000000000000')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(404);
  });
});
