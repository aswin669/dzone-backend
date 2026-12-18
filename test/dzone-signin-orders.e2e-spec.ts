import request from 'supertest';

import { type TestApp, buildTestApp, closeTestApp } from './helpers/build-app';
import { createCategoryViaApi, createProductViaApi } from './helpers/fixtures';
import { setupAdminUser, setupRegularUserToken } from './helpers/test-users';

/** D-Zone takes orders from signed-in customers only; the other stores still take guests. */
describe('D-Zone orders require sign-in (E2E)', () => {
  let app: TestApp;

  beforeAll(async () => {
    app = await buildTestApp();
  });
  afterAll(async () => {
    await closeTestApp(app);
  });

  const order = (productId: string, originStore: string) => ({
    originStore,
    customerName: 'Test Buyer',
    customerEmail: 'buyer@dzone.test',
    customerPhone: '+919876543210',
    shippingAddress: {
      line1: '123 MG Road',
      city: 'Bengaluru',
      state: 'KA',
      postalCode: '560001',
      country: 'India',
    },
    paymentMethod: 'COD',
    items: [{ productId, qty: 1 }],
  });

  async function product(adminToken: string, store: 'd-zone' | 'dream-moto', slug: string) {
    const cat = await createCategoryViaApi(app, adminToken, { store, name: `Cat ${slug}`, slug: `cat-${slug}` });
    return createProductViaApi(app, adminToken, cat.id, {
      store,
      name: `Product ${slug}`,
      slug,
      sku: `SKU-${slug}`.toUpperCase(),
      stock: 5,
      status: 'Active',
    });
  }

  it('refuses a guest D-Zone order and takes nothing from stock', async () => {
    const { accessToken: admin } = await setupAdminUser(app);
    const p = await product(admin, 'd-zone', 'dz-guest');

    const res = await request(app.server).post('/api/orders').send(order(p.id, 'd-zone')).expect(401);
    expect(res.body.message).toMatch(/sign in/i);

    const after = await request(app.server).get(`/api/products/${p.id}?store=d-zone`).expect(200);
    expect(after.body.data.stock).toBe(5);
  });

  it('accepts a D-Zone order from a signed-in customer', async () => {
    const { accessToken: admin } = await setupAdminUser(app);
    const p = await product(admin, 'd-zone', 'dz-user');
    const token = await setupRegularUserToken(app);

    const res = await request(app.server)
      .post('/api/orders')
      .set('Authorization', `Bearer ${token}`)
      .send(order(p.id, 'd-zone'))
      .expect(201);
    expect(res.body.data.orders[0].store).toBe('d-zone');
  });

  it('still accepts guest orders on Dream Moto', async () => {
    const { accessToken: admin } = await setupAdminUser(app);
    const p = await product(admin, 'dream-moto', 'dm-guest');

    const res = await request(app.server).post('/api/orders').send(order(p.id, 'dream-moto')).expect(201);
    expect(res.body.data.orders[0].store).toBe('dream-moto');
  });
});
