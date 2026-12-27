import request from 'supertest';

import { type TestApp, buildTestApp, closeTestApp } from './helpers/build-app';
import { createCategoryViaApi, createProductViaApi } from './helpers/fixtures';
import { setupAdminUser, customerAuthHeader } from './helpers/test-users';

describe('Storefront Orders & Multi-Store Split Checkout API (E2E)', () => {
  let app: TestApp;

  beforeAll(async () => {
    app = await buildTestApp();
  });

  afterAll(async () => {
    await closeTestApp(app);
  });

  it('GET /api/orders/my should return 401 without token', async () => {
    const res = await request(app.server).get('/api/orders/my').expect(401);
    expect(res.body.status).toBe('error');
  });

  it('should register customer, auto-split multi-store checkout, decrement stock, and filter /api/orders/my by store', async () => {
    const { accessToken: adminToken } = await setupAdminUser(app);

    const motoCat = await createCategoryViaApi(app, adminToken, {
      store: 'dream-moto',
      name: 'Helmets',
      slug: 'helmets',
    });
    const decoreCat = await createCategoryViaApi(app, adminToken, {
      store: 'dream-decore',
      name: 'Lighting',
      slug: 'lighting',
    });

    const motoProduct = await createProductViaApi(app, adminToken, motoCat.id, {
      store: 'dream-moto',
      name: 'Apex Helmet',
      slug: 'apex-helmet',
      sku: 'DM-HLM-101',
      price: 500,
      variants: [
        { size: 'M', color: 'Matte Black', sku: 'DM-HLM-101-M', stock: 5 },
      ],
    });

    const decoreProduct = await createProductViaApi(
      app,
      adminToken,
      decoreCat.id,
      {
        store: 'dream-decore',
        name: 'Brass Lamp',
        slug: 'brass-lamp',
        sku: 'DD-LMP-101',
        price: 3000,
        stock: 4,
      },
    );

    const registerRes = await request(app.server)
      .post('/api/auth/register')
      .send({
        email: 'rider@dzone.test',
        password: 'Password123!',
        name: 'Aarav Rider',
      })
      .expect(201);

    const customerToken = registerRes.body.data.accessToken as string;

    const checkoutRes = await request(app.server)
      .post('/api/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        customerName: 'Aarav Rider',
        customerEmail: 'rider@dzone.test',
        customerPhone: '+919876543210',
        shippingAddress: {
          line1: '123 MG Road',
          city: 'Bengaluru',
          state: 'KA',
          postalCode: '560001',
          country: 'India',
        },
        paymentMethod: 'ONLINE',
        items: [
          {
            productId: motoProduct.id,
            size: 'M',
            color: 'Matte Black',
            qty: 1,
          },
          {
            productId: decoreProduct.id,
            qty: 1,
          },
        ],
      })
      .expect(201);

    expect(checkoutRes.body.status).toBe('success');
    const { checkoutId, grandTotal, orders } = checkoutRes.body.data;
    expect(checkoutId).toMatch(/^CHK-/);
    expect(orders).toHaveLength(2);
    // Moto: 500 (< 999 => 99 shipping = 599), Decore: 3000 (>= 2499 => 0 shipping = 3000)
    expect(grandTotal).toBe(3599);

    const allOrdersRes = await request(app.server)
      .get('/api/orders/my')
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200);
    expect(allOrdersRes.body.data).toHaveLength(2);

    const motoOnlyRes = await request(app.server)
      .get('/api/orders/my?store=dream-moto')
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200);
    expect(motoOnlyRes.body.data).toHaveLength(1);
    expect(motoOnlyRes.body.data[0].store).toBe('dream-moto');
    expect(motoOnlyRes.body.data[0].orderNumber).toMatch(/^DM-/);

    const decoreOnlyRes = await request(app.server)
      .get('/api/orders/my?store=DREAM_DECORE')
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(200);
    expect(decoreOnlyRes.body.data).toHaveLength(1);
    expect(decoreOnlyRes.body.data[0].store).toBe('dream-decore');
    expect(decoreOnlyRes.body.data[0].orderNumber).toMatch(/^DD-/);

    // Verify stock was decremented
    const updatedMoto = await request(app.server)
      .get(`/api/products/${motoProduct.id}`)
      .expect(200);
    expect(updatedMoto.body.data.stock).toBe(4);
    expect(updatedMoto.body.data.variants[0].stock).toBe(4);

    // Admin can list and update order status
    const adminListRes = await request(app.server)
      .get('/api/admin/orders?store=dream-moto')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(adminListRes.body.data).toHaveLength(1);

    const orderId = adminListRes.body.data[0].id as string;
    const orderNumber = adminListRes.body.data[0].orderNumber as string;

    // Admin order detail
    const adminDetailRes = await request(app.server)
      .get(`/api/admin/orders/${orderId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(adminDetailRes.body.data.user.email).toBe('rider@dzone.test');

    // An unpaid ONLINE order waits for payment and can't be shipped yet.
    expect(adminDetailRes.body.data.orderStatus).toBe('PENDING');
    await request(app.server)
      .patch(`/api/admin/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ orderStatus: 'SHIPPED' })
      .expect(400);

    // Admin update status + tracking stages, recording the payment received
    const statusRes = await request(app.server)
      .patch(`/api/admin/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        paymentStatus: 'PAID',
        orderStatus: 'SHIPPED',
        courier: 'BlueDart Express',
        awb: 'BLU-88421094',
        currentStage: 3,
        trackingStages: [
          {
            name: 'Order Placed',
            time: '2026-12-08 10:00',
            done: true,
            desc: 'Order confirmed.',
          },
          {
            name: 'In Transit',
            time: '2026-12-08 17:00',
            done: true,
            desc: 'In transit.',
          },
        ],
      })
      .expect(200);
    expect(statusRes.body.data.orderStatus).toBe('SHIPPED');
    expect(statusRes.body.data.courier).toBe('BlueDart Express');

    // Public order tracking
    const trackRes = await request(app.server)
      .get(`/api/orders/track/${orderNumber}`)
      .expect(200);
    expect(trackRes.body.data.awb).toBe('BLU-88421094');
    expect(trackRes.body.data.currentStage).toBe(3);

    // Cannot cancel an already SHIPPED order -> 400
    await request(app.server)
      .patch(`/api/orders/${orderId}/cancel`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ reason: 'Changed mind' })
      .expect(400);

    // Cancel the Decore order (still CONFIRMED) and verify stock restoration
    const decoreOrderId = decoreOnlyRes.body.data[0].id as string;
    const cancelRes = await request(app.server)
      .patch(`/api/orders/${decoreOrderId}/cancel`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ reason: 'Ordered wrong finish' })
      .expect(200);
    expect(cancelRes.body.data.orderStatus).toBe('CANCELLED');
    // ONLINE orders stay PENDING until a gateway confirms payment, so an
    // unpaid cancelled order has nothing to refund.
    expect(cancelRes.body.data.paymentStatus).toBe('PENDING');

    const restoredDecore = await request(app.server)
      .get(`/api/products/${decoreProduct.id}`)
      .expect(200);
    expect(restoredDecore.body.data.stock).toBe(4);
  });

  it('POST /api/orders should return 400 when stock is insufficient', async () => {
    const { accessToken: adminToken } = await setupAdminUser(app);
    const cat = await createCategoryViaApi(app, adminToken);
    const product = await createProductViaApi(app, adminToken, cat.id, {
      stock: 1,
    });

    const res = await request(app.server)
      .post('/api/orders')
      .set(await customerAuthHeader(app))
      .send({
        customerName: 'Guest User',
        customerEmail: 'guest@dzone.test',
        customerPhone: '+919876543210',
        shippingAddress: {
          line1: '123 MG Road',
          city: 'Bengaluru',
          state: 'KA',
          postalCode: '560001',
          country: 'India',
        },
        paymentMethod: 'COD',
        items: [{ productId: product.id, qty: 5 }],
      })
      .expect(400);

    expect(res.body.status).toBe('error');
  });
});
