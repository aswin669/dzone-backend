import request from 'supertest';

import { prisma } from '../src/infrastructure/prisma';
import { type TestApp, buildTestApp, closeTestApp } from './helpers/build-app';
import { createCategoryViaApi, createProductViaApi } from './helpers/fixtures';
import { setupAdminUser, customerAuthHeader } from './helpers/test-users';

/**
 * Phase 0 integrity rules: server-side coupons, origin-store enforcement,
 * honest payment status, cancellation restock (customer and admin), the
 * inventory ledger and order status history.
 */
describe('Order & Inventory Integrity (E2E)', () => {
  let app: TestApp;

  beforeAll(async () => {
    app = await buildTestApp();
  });

  afterAll(async () => {
    await closeTestApp(app);
  });

  const future = () =>
    new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

  const orderBody = (
    items: Array<Record<string, unknown>>,
    extra: Record<string, unknown> = {},
  ) => ({
    customerName: 'Asha Menon',
    customerEmail: 'asha@dzone.test',
    customerPhone: '+919800000000',
    shippingAddress: {
      line1: '12 Marine Drive',
      city: 'Kochi',
      state: 'KL',
      postalCode: '682001',
      country: 'India',
    },
    paymentMethod: 'COD',
    items,
    ...extra,
  });

  const stockOf = async (productId: string) =>
    (await prisma.product.findUniqueOrThrow({ where: { id: productId } })).stock;

  it('applies the coupon server-side, records the redemption, and enforces the usage limit atomically', async () => {
    const { accessToken } = await setupAdminUser(app);
    const cat = await createCategoryViaApi(app, accessToken, { store: 'dream-moto' });
    const product = await createProductViaApi(app, accessToken, cat.id, {
      store: 'dream-moto',
      price: 1000,
      stock: 10,
    });

    await request(app.server)
      .post('/api/admin/coupons')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        code: 'SAVE10',
        store: 'dream-moto',
        type: 'PERCENTAGE',
        value: 10,
        usageLimit: 1,
        expiryDate: future(),
      })
      .expect(201);

    const res = await request(app.server)
      .post('/api/orders')
      .set(await customerAuthHeader(app))
      .send(
        orderBody([{ productId: product.id, qty: 1 }], {
          couponCode: 'save10',
          originStore: 'dream-moto',
        }),
      )
      .expect(201);

    const [order] = res.body.data.orders;
    expect(order.subtotal).toBe(1000);
    expect(order.discount).toBe(100);
    expect(order.shippingFee).toBe(0); // 1000 >= 999 free-shipping threshold
    expect(order.total).toBe(900);
    expect(order.couponCode).toBe('SAVE10');

    const coupon = await prisma.coupon.findUniqueOrThrow({
      where: { code: 'SAVE10' },
    });
    expect(coupon.usedCount).toBe(1);
    const redemptions = await prisma.couponRedemption.findMany({
      where: { couponId: coupon.id },
    });
    expect(redemptions).toHaveLength(1);
    expect(Number(redemptions[0].discount)).toBe(100);

    // Limit reached: the whole checkout is rejected and no stock is taken.
    const stockBefore = await stockOf(product.id);
    const second = await request(app.server)
      .post('/api/orders')
      .set(await customerAuthHeader(app))
      .send(
        orderBody([{ productId: product.id, qty: 1 }], { couponCode: 'SAVE10' }),
      )
      .expect(400);
    expect(second.body.message).toMatch(/usage limit/i);
    expect(await stockOf(product.id)).toBe(stockBefore);
  });

  it('rejects a coupon scoped to a storefront that is not in the cart', async () => {
    const { accessToken } = await setupAdminUser(app);
    const cat = await createCategoryViaApi(app, accessToken, { store: 'dream-moto' });
    const product = await createProductViaApi(app, accessToken, cat.id, {
      store: 'dream-moto',
      price: 500,
      stock: 5,
    });

    await request(app.server)
      .post('/api/admin/coupons')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        code: 'DECORE50',
        store: 'dream-decore',
        type: 'FIXED',
        value: 50,
        expiryDate: future(),
      })
      .expect(201);

    await request(app.server)
      .post('/api/orders')
      .set(await customerAuthHeader(app))
      .send(
        orderBody([{ productId: product.id, qty: 1 }], {
          couponCode: 'DECORE50',
        }),
      )
      .expect(400);
    expect(await stockOf(product.id)).toBe(5);
  });

  it('refuses to sell a product on a storefront it is not assigned to (no silent fallback)', async () => {
    const { accessToken } = await setupAdminUser(app);
    const cat = await createCategoryViaApi(app, accessToken, { store: 'dream-moto' });
    const product = await createProductViaApi(app, accessToken, cat.id, {
      store: 'dream-moto',
      stock: 3,
    });

    const res = await request(app.server)
      .post('/api/orders')
      .set(await customerAuthHeader(app))
      .send(
        orderBody([{ productId: product.id, qty: 1 }], {
          originStore: 'dream-decore',
        }),
      )
      .expect(400);
    expect(res.body.message).toMatch(/not available on Decore Dreams/);
    expect(await stockOf(product.id)).toBe(3);
  });

  it('keeps ONLINE payments PENDING until a gateway confirms them', async () => {
    const { accessToken } = await setupAdminUser(app);
    const cat = await createCategoryViaApi(app, accessToken, { store: 'dream-moto' });
    const product = await createProductViaApi(app, accessToken, cat.id, {
      store: 'dream-moto',
      stock: 3,
    });

    const res = await request(app.server)
      .post('/api/orders')
      .set(await customerAuthHeader(app))
      .send(
        orderBody([{ productId: product.id, qty: 1 }], {
          paymentMethod: 'ONLINE',
        }),
      )
      .expect(201);
    expect(res.body.data.orders[0].paymentStatus).toBe('PENDING');
  });

  it('admin cancellation restocks shared inventory once, records history and the ledger, and cannot be reopened', async () => {
    const { accessToken } = await setupAdminUser(app);
    const cat = await createCategoryViaApi(app, accessToken, { store: 'dream-moto' });
    const product = await createProductViaApi(app, accessToken, cat.id, {
      store: 'dream-moto',
      price: 400,
      stock: 5,
    });

    const placed = await request(app.server)
      .post('/api/orders')
      .set(await customerAuthHeader(app))
      .send(orderBody([{ productId: product.id, qty: 2 }]))
      .expect(201);
    const orderId = placed.body.data.orders[0].id as string;
    expect(await stockOf(product.id)).toBe(3);

    const cancelled = await request(app.server)
      .patch(`/api/admin/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ orderStatus: 'CANCELLED', cancelReason: 'Customer called' })
      .expect(200);
    expect(cancelled.body.data.orderStatus).toBe('CANCELLED');
    expect(cancelled.body.data.cancelReason).toBe('Customer called');
    expect(await stockOf(product.id)).toBe(5);

    // Repeating CANCELLED must not restock a second time.
    await request(app.server)
      .patch(`/api/admin/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ orderStatus: 'CANCELLED' })
      .expect(200);
    expect(await stockOf(product.id)).toBe(5);

    // Reopening would resell restocked goods.
    await request(app.server)
      .patch(`/api/admin/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ orderStatus: 'PROCESSING' })
      .expect(400);

    const detail = await request(app.server)
      .get(`/api/admin/orders/${orderId}`)
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
    const history = detail.body.data.statusHistory as Array<{
      toStatus: string;
      actor: string;
      adminName: string | null;
    }>;
    expect(history.map((e) => e.toStatus)).toEqual(['CONFIRMED', 'CANCELLED']);
    expect(history[0].actor).toBe('CUSTOMER');
    expect(history[1].actor).toBe('ADMIN');
    expect(history[1].adminName).toBe('Test Super Admin');

    const ledger = await request(app.server)
      .get(`/api/admin/inventory/movements?productId=${product.id}`)
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
    const movements = ledger.body.data as Array<{
      reason: string;
      delta: number;
      balanceAfter: number;
    }>;
    // Newest first: cancel (+2 → 5), order (-2 → 3), opening balance (+5 → 5).
    expect(movements.map((m) => [m.reason, m.delta, m.balanceAfter])).toEqual([
      ['ORDER_CANCEL', 2, 5],
      ['ORDER', -2, 3],
      ['ADMIN_ADJUST', 5, 5],
    ]);
  });

  it('customer cancellation restocks the variant and keeps product stock equal to the variant total', async () => {
    const { accessToken: adminToken } = await setupAdminUser(app);
    const cat = await createCategoryViaApi(app, adminToken, { store: 'dream-moto' });
    const product = await createProductViaApi(app, adminToken, cat.id, {
      store: 'dream-moto',
      price: 700,
      variants: [
        { size: 'M', color: 'Black', sku: 'INT-M-BLK', stock: 4 },
        { size: 'L', color: 'Black', sku: 'INT-L-BLK', stock: 6 },
      ],
    });
    expect(product.stock).toBe(10);

    const reg = await request(app.server)
      .post('/api/auth/register')
      .send({ email: 'asha@dzone.test', password: 'Password123!', name: 'Asha' })
      .expect(201);
    const customerToken = reg.body.data.accessToken as string;

    const placed = await request(app.server)
      .post('/api/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .send(
        orderBody([
          { productId: product.id, size: 'L', color: 'Black', qty: 2 },
        ]),
      )
      .expect(201);
    const orderId = placed.body.data.orders[0].id as string;

    const afterOrder = await prisma.product.findUniqueOrThrow({
      where: { id: product.id },
      include: { variants: true },
    });
    expect(afterOrder.stock).toBe(8);
    expect(afterOrder.variants.find((v) => v.size === 'L')!.stock).toBe(4);

    await request(app.server)
      .patch(`/api/orders/${orderId}/cancel`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ reason: 'Ordered wrong size' })
      .expect(200);

    const afterCancel = await prisma.product.findUniqueOrThrow({
      where: { id: product.id },
      include: { variants: true },
    });
    expect(afterCancel.variants.find((v) => v.size === 'L')!.stock).toBe(6);
    expect(afterCancel.stock).toBe(
      afterCancel.variants.reduce((sum, v) => sum + v.stock, 0),
    );
  });

  it('refuses a product-level quick stock update on a product with variants', async () => {
    const { accessToken } = await setupAdminUser(app);
    const cat = await createCategoryViaApi(app, accessToken, { store: 'dream-moto' });
    const product = await createProductViaApi(app, accessToken, cat.id, {
      store: 'dream-moto',
      variants: [{ size: 'M', color: 'Red', sku: 'QS-M-RED', stock: 2 }],
    });

    await request(app.server)
      .patch(`/api/admin/products/${product.id}/stock`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ stock: 50 })
      .expect(400);

    const ok = await request(app.server)
      .patch(`/api/admin/products/${product.id}/stock`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ variantId: product.variants[0].id, stock: 7 })
      .expect(200);
    expect(ok.body.data.stock).toBe(7);
  });
});
