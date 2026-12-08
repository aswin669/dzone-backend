import request from 'supertest';

import { type TestApp, buildTestApp, closeTestApp } from './helpers/build-app';
import { createCategoryViaApi, createProductViaApi } from './helpers/fixtures';
import { setupAdminUser } from './helpers/test-users';

describe('Storefront Cart API (E2E)', () => {
  let app: TestApp;

  beforeAll(async () => {
    app = await buildTestApp();
  });

  afterAll(async () => {
    await closeTestApp(app);
  });

  it('GET /api/cart should return 400 when neither auth nor x-cart-id is provided', async () => {
    await request(app.server).get('/api/cart').expect(400);
  });

  it('should support guest x-cart-id cart, stock validation, qty update/remove, merge on login, and auto-clear on checkout', async () => {
    const { accessToken: adminToken } = await setupAdminUser(app);
    const motoCat = await createCategoryViaApi(app, adminToken, {
      store: 'dream-moto',
    });
    const product = await createProductViaApi(app, adminToken, motoCat.id, {
      store: 'dream-moto',
      price: 1000,
      variants: [{ size: 'M', color: 'Matte Black', stock: 3 }],
    });

    const guestId = 'guest-cart-abc-123';

    // 1. Add item to guest cart
    const addRes = await request(app.server)
      .post('/api/cart/items')
      .set('x-cart-id', guestId)
      .send({
        productId: product.id,
        size: 'M',
        color: 'Matte Black',
        qty: 2,
      })
      .expect(201);

    expect(addRes.body.data.itemCount).toBe(2);
    expect(addRes.body.data.subtotal).toBe(2000);
    const itemId = addRes.body.data.items[0].id as string;

    // 2. Exceeding stock -> 400
    await request(app.server)
      .post('/api/cart/items')
      .set('x-cart-id', guestId)
      .send({
        productId: product.id,
        size: 'M',
        color: 'Matte Black',
        qty: 2,
      })
      .expect(400);

    // 3. Update qty
    const patchRes = await request(app.server)
      .patch(`/api/cart/items/${itemId}`)
      .set('x-cart-id', guestId)
      .send({ qty: 1 })
      .expect(200);
    expect(patchRes.body.data.subtotal).toBe(1000);

    // 4. Register customer and merge guest cart
    const regRes = await request(app.server)
      .post('/api/auth/register')
      .send({
        email: 'cartuser@dzone.test',
        password: 'Password123!',
        name: 'Cart User',
      })
      .expect(201);
    const customerToken = regRes.body.data.accessToken as string;

    const mergeRes = await request(app.server)
      .post('/api/cart/merge')
      .set('Authorization', `Bearer ${customerToken}`)
      .set('x-cart-id', guestId)
      .send({})
      .expect(200);
    expect(mergeRes.body.data.items).toHaveLength(1);
    expect(mergeRes.body.data.items[0].qty).toBe(1);

    // 5. Checkout auto-clears customer cart
    await request(app.server)
      .post('/api/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        customerName: 'Cart User',
        customerEmail: 'cartuser@dzone.test',
        customerPhone: '+919876543210',
        shippingAddress: {
          line1: '123 Road',
          city: 'Pune',
          state: 'MH',
          postalCode: '411001',
          country: 'India',
        },
        paymentMethod: 'ONLINE',
        items: [
          { productId: product.id, size: 'M', color: 'Matte Black', qty: 1 },
        ],
      })
      .expect(201);

    const cartAfterOrder = await request(app.server)
      .get('/api/cart')
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200);
    expect(cartAfterOrder.body.data.items).toHaveLength(0);
    expect(cartAfterOrder.body.data.subtotal).toBe(0);
  });
});
