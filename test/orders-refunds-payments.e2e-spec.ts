import crypto from 'crypto';

import request from 'supertest';

import { prisma } from '../src/infrastructure/prisma';
import { type TestApp, buildTestApp, closeTestApp } from './helpers/build-app';
import { createCategoryViaApi, createProductViaApi } from './helpers/fixtures';
import { customerAuthHeader, setupAdminUser } from './helpers/test-users';

const KEY_SECRET = 'test_key_secret';
const WEBHOOK_SECRET = 'test_webhook_secret';

/**
 * Phase 3: per-storefront order and invoice numbers, invoices, refunds,
 * online payments (Razorpay, with the HTTP calls stubbed but signatures
 * checked for real), inventory adjust/reconcile and the CSV export.
 */
describe('Orders, refunds, payments & inventory (E2E)', () => {
  let app: TestApp;
  let token: string;

  beforeAll(async () => {
    process.env.RAZORPAY_KEY_ID = 'rzp_test_key';
    process.env.RAZORPAY_KEY_SECRET = KEY_SECRET;
    process.env.RAZORPAY_WEBHOOK_SECRET = WEBHOOK_SECRET;
    app = await buildTestApp();
  });

  afterAll(async () => {
    delete process.env.RAZORPAY_KEY_ID;
    delete process.env.RAZORPAY_KEY_SECRET;
    delete process.env.RAZORPAY_WEBHOOK_SECRET;
    await closeTestApp(app);
  });

  beforeEach(async () => {
    jest.restoreAllMocks();
    ({ accessToken: token } = await setupAdminUser(app));
  });

  const auth = () => ({ Authorization: `Bearer ${token}` });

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
    originStore: 'dream-moto',
    items,
    ...extra,
  });

  async function product(
    price: number,
    stock: number,
    store: 'dream-moto' | 'd-zone' = 'dream-moto',
  ) {
    const cat = await createCategoryViaApi(app, token, { store });
    return createProductViaApi(app, token, cat.id, { store, price, stock });
  }

  async function placeOrder(body: Record<string, unknown>) {
    const signIn = await customerAuthHeader(app);
    const res = await request(app.server).post('/api/orders').set(signIn).send(body).expect(201);
    return res.body.data as {
      checkoutId: string;
      orders: Array<{ id: string; orderNumber: string; total: number; items: Array<{ id: string }> }>;
    };
  }

  const setStatus = (id: string, body: Record<string, unknown>) =>
    request(app.server).patch(`/api/admin/orders/${id}/status`).set(auth()).send(body);

  const stockOf = async (productId: string) =>
    (await prisma.product.findUniqueOrThrow({ where: { id: productId } })).stock;

  const binary = (
    res: NodeJS.ReadableStream,
    cb: (err: Error | null, body: Buffer) => void,
  ) => {
    const chunks: Buffer[] = [];
    res.on('data', (c: Buffer) => chunks.push(Buffer.from(c)));
    res.on('end', () => cb(null, Buffer.concat(chunks)));
  };

  const sign = (secret: string, payload: string) =>
    crypto.createHmac('sha256', secret).update(payload).digest('hex');

  it('numbers orders per storefront and invoices them once, from a per-storefront series', async () => {
    const moto = await product(1000, 10);
    const zone = await product(1000, 10, 'd-zone');

    const first = await placeOrder(orderBody([{ productId: moto.id, qty: 1 }]));
    const second = await placeOrder(orderBody([{ productId: moto.id, qty: 1 }]));
    const dz = await placeOrder(
      orderBody([{ productId: zone.id, qty: 1 }], { originStore: 'd-zone' }),
    );

    expect(first.checkoutId).toMatch(/^CHK-[0-9A-F]{16}$/);
    const n1 = first.orders[0].orderNumber;
    const n2 = second.orders[0].orderNumber;
    expect(n1).toMatch(/^DM-\d{4,}$/);
    expect(Number(n2.slice(3))).toBe(Number(n1.slice(3)) + 1);
    expect(dz.orders[0].orderNumber).toMatch(/^DZ-\d{4,}$/);

    const orderId = first.orders[0].id;
    const pdf = await request(app.server)
      .get(`/api/admin/orders/${orderId}/invoice`)
      .set(auth())
      .buffer(true)
      .parse(binary as never)
      .expect(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');

    const invoiced = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    expect(invoiced.invoiceNumber).toMatch(/^INV-DM-\d{6}$/);

    // Downloading again keeps the number.
    await request(app.server)
      .get(`/api/admin/orders/${orderId}/invoice`)
      .set(auth())
      .buffer(true)
      .parse(binary as never)
      .expect(200);
    const again = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    expect(again.invoiceNumber).toBe(invoiced.invoiceNumber);

    // An online order is not invoiced before it is paid.
    const online = await placeOrder(
      orderBody([{ productId: moto.id, qty: 1 }], { paymentMethod: 'ONLINE' }),
    );
    const blocked = await request(app.server)
      .get(`/api/admin/orders/${online.orders[0].id}/invoice`)
      .set(auth())
      .expect(409);
    expect(blocked.body.message).toMatch(/payment/i);
  });

  it('refunds: limits, restock per line, manual processing, payment status follows the refunded total', async () => {
    const p = await product(1000, 10);
    const { orders } = await placeOrder(orderBody([{ productId: p.id, qty: 3 }]));
    const order = orders[0];
    const lineId = order.items[0].id;
    expect(order.total).toBe(3000);
    expect(await stockOf(p.id)).toBe(7);

    const refundUrl = `/api/admin/orders/${order.id}/refunds`;

    // Unpaid orders cannot be refunded.
    await request(app.server)
      .post(refundUrl)
      .set(auth())
      .send({ amount: 100, reason: 'Goodwill' })
      .expect(409);

    await setStatus(order.id, { orderStatus: 'DELIVERED', paymentStatus: 'PAID' }).expect(200);

    // Refunded states are owned by the refund flow.
    const manual = await setStatus(order.id, { paymentStatus: 'REFUNDED' }).expect(400);
    expect(manual.body.message).toMatch(/refund/i);

    const created = await request(app.server)
      .post(refundUrl)
      .set(auth())
      .send({
        amount: 1000,
        reason: 'One helmet returned damaged',
        restockItems: [{ orderItemId: lineId, qty: 1 }],
      })
      .expect(201);
    const refundId = created.body.data.id as string;
    expect(created.body.data.status).toBe('PENDING');
    expect(await stockOf(p.id)).toBe(7); // nothing moves until processed

    const tooMuch = await request(app.server)
      .post(refundUrl)
      .set(auth())
      .send({ amount: 2500, reason: 'Too much' })
      .expect(400);
    expect(tooMuch.body.details).toEqual({ refundableAmount: 2000 });

    await request(app.server)
      .post(refundUrl)
      .set(auth())
      .send({ amount: 10, reason: 'Over-return', restockItems: [{ orderItemId: lineId, qty: 3 }] })
      .expect(400);

    // No payment through the gateway: processed as a manual refund.
    const processed = await request(app.server)
      .post(`${refundUrl}/${refundId}/process`)
      .set(auth())
      .send({ reference: 'UTR-123' })
      .expect(200);
    expect(processed.body.data).toMatchObject({
      status: 'PROCESSED',
      method: 'MANUAL',
      reference: 'UTR-123',
      restocked: true,
    });
    expect(await stockOf(p.id)).toBe(8);
    const restockRow = await prisma.inventoryMovement.findFirst({
      where: { orderId: order.id, reason: 'REFUND_RESTOCK' },
    });
    expect(restockRow).toMatchObject({ delta: 1, balanceAfter: 8 });

    await request(app.server)
      .post(`${refundUrl}/${refundId}/process`)
      .set(auth())
      .send({})
      .expect(409);

    let detail = await request(app.server)
      .get(`/api/admin/orders/${order.id}`)
      .set(auth())
      .expect(200);
    expect(detail.body.data.paymentStatus).toBe('PARTIALLY_REFUNDED');
    expect(detail.body.data.refundableAmount).toBe(2000);

    // Rejecting gives the amount back to "refundable".
    const toReject = await request(app.server)
      .post(refundUrl)
      .set(auth())
      .send({ amount: 500, reason: 'Customer asked twice' })
      .expect(201);
    await request(app.server)
      .post(`${refundUrl}/${toReject.body.data.id}/reject`)
      .set(auth())
      .send({ note: 'Duplicate request' })
      .expect(200);

    const rest = await request(app.server)
      .post(refundUrl)
      .set(auth())
      .send({ amount: 2000, reason: 'Order returned' })
      .expect(201);
    await request(app.server)
      .post(`${refundUrl}/${rest.body.data.id}/process`)
      .set(auth())
      .send({ method: 'MANUAL' })
      .expect(200);

    detail = await request(app.server)
      .get(`/api/admin/orders/${order.id}`)
      .set(auth())
      .expect(200);
    expect(detail.body.data.paymentStatus).toBe('REFUNDED');
    expect(detail.body.data.refundableAmount).toBe(0);
    expect(detail.body.data.refunds.map((r: { status: string }) => r.status)).toEqual([
      'PROCESSED',
      'REJECTED',
      'PROCESSED',
    ]);
  });

  it('takes completed refunds off revenue, and only those', async () => {
    const figures = async () => {
      const get = (path: string) =>
        request(app.server).get(`/api/admin/analytics/${path}`).set(auth()).expect(200);
      const [overview, dashboard] = await Promise.all([
        get('overview?store=dream-moto'),
        get('dashboard?store=dream-moto'),
      ]);
      const sum = (days: { revenue: number }[]) => days.reduce((s, d) => s + d.revenue, 0);
      return [
        overview.body.data.totalRevenue,
        sum(overview.body.data.dailyRevenue),
        dashboard.body.data.kpis.totalRevenue,
        sum(dashboard.body.data.dailySales),
        dashboard.body.data.revenueByStorefront[0]?.revenue ?? 0,
      ].map((n: number) => Number(n.toFixed(2)));
    };
    const [before] = await figures();

    const p = await product(1000, 10);
    const { orders } = await placeOrder(orderBody([{ productId: p.id, qty: 3 }]));
    await setStatus(orders[0].id, { orderStatus: 'DELIVERED', paymentStatus: 'PAID' }).expect(200);
    expect(await figures()).toEqual(Array(5).fill(before + 3000));

    const url = `/api/admin/orders/${orders[0].id}/refunds`;
    const refund = await request(app.server)
      .post(url)
      .set(auth())
      .send({ amount: 500.5, reason: 'Scratched' })
      .expect(201);
    // Asked for, not paid out yet.
    expect(await figures()).toEqual(Array(5).fill(before + 3000));

    await request(app.server)
      .post(`${url}/${refund.body.data.id}/process`)
      .set(auth())
      .send({ method: 'MANUAL', reference: 'UPI-1' })
      .expect(200);
    expect(await figures()).toEqual(Array(5).fill(before + 2499.5));
  });

  it('cancelling a paid order queues a refund and does not restock units a refund already returned', async () => {
    const p = await product(1000, 10);
    const { orders } = await placeOrder(orderBody([{ productId: p.id, qty: 2 }]));
    const order = orders[0];
    await setStatus(order.id, { paymentStatus: 'PAID' }).expect(200);
    expect(await stockOf(p.id)).toBe(8);

    const refundUrl = `/api/admin/orders/${order.id}/refunds`;
    const partial = await request(app.server)
      .post(refundUrl)
      .set(auth())
      .send({
        amount: 1000,
        reason: 'One returned',
        restockItems: [{ orderItemId: order.items[0].id, qty: 1 }],
      })
      .expect(201);
    await request(app.server)
      .post(`${refundUrl}/${partial.body.data.id}/process`)
      .set(auth())
      .send({})
      .expect(200);
    expect(await stockOf(p.id)).toBe(9);

    await setStatus(order.id, { orderStatus: 'CANCELLED', cancelReason: 'Customer request' }).expect(200);
    expect(await stockOf(p.id)).toBe(10); // only the unit not already returned

    const detail = await request(app.server)
      .get(`/api/admin/orders/${order.id}`)
      .set(auth())
      .expect(200);
    expect(detail.body.data.paymentStatus).toBe('PARTIALLY_REFUNDED');
    const queued = detail.body.data.refunds.find(
      (r: { status: string }) => r.status === 'PENDING',
    );
    expect(queued).toMatchObject({ amount: 1000, restockItems: [] });
    expect(queued.reason).toMatch(/Order cancelled/);

    // A cancelled order cannot have stock "returned" again.
    await request(app.server)
      .post(refundUrl)
      .set(auth())
      .send({ amount: 1, reason: 'x', restockItems: [{ orderItemId: order.items[0].id, qty: 1 }] })
      .expect(400);

    await request(app.server)
      .post(`${refundUrl}/${queued.id}/process`)
      .set(auth())
      .send({})
      .expect(200);
    const final = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(final.paymentStatus).toBe('REFUNDED');
    expect(await stockOf(p.id)).toBe(10);
  });

  it('online payment: gateway order, signature verification, idempotent capture, webhook and gateway refunds', async () => {
    const gateway = app.di.paymentGateway;
    const createOrder = jest
      .spyOn(gateway, 'createOrder')
      .mockResolvedValue({ id: 'order_TEST1', amount: 59900, currency: 'INR' });

    const p = await product(500, 10);
    const checkout = await placeOrder(
      orderBody([{ productId: p.id, qty: 1 }], { paymentMethod: 'ONLINE' }),
    );
    const order = checkout.orders[0];
    expect(order.total).toBe(599); // 500 + 99 shipping

    const config = await request(app.server).get('/api/payments/config').expect(200);
    expect(config.body.data.razorpay).toEqual({ enabled: true, keyId: 'rzp_test_key' });

    const start = await request(app.server)
      .post('/api/payments/razorpay/order')
      .send({ checkoutId: checkout.checkoutId })
      .expect(200);
    expect(start.body.data).toMatchObject({
      keyId: 'rzp_test_key',
      gatewayOrderId: 'order_TEST1',
      amount: 59900,
      currency: 'INR',
    });
    // Retrying reuses the open gateway order.
    await request(app.server)
      .post('/api/payments/razorpay/order')
      .send({ checkoutId: checkout.checkoutId })
      .expect(200);
    expect(createOrder).toHaveBeenCalledTimes(1);
    expect(createOrder).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 59900, receipt: checkout.checkoutId }),
    );

    await request(app.server)
      .post('/api/payments/razorpay/verify')
      .send({
        razorpay_order_id: 'order_TEST1',
        razorpay_payment_id: 'pay_1',
        razorpay_signature: 'forged',
      })
      .expect(400);

    const verified = await request(app.server)
      .post('/api/payments/razorpay/verify')
      .send({
        razorpay_order_id: 'order_TEST1',
        razorpay_payment_id: 'pay_1',
        razorpay_signature: sign(KEY_SECRET, 'order_TEST1|pay_1'),
      })
      .expect(200);
    expect(verified.body.data.paid).toBe(true);
    expect(
      (await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).paymentStatus,
    ).toBe('PAID');

    // The webhook for the same payment changes nothing.
    const captured = JSON.stringify({
      event: 'payment.captured',
      payload: { payment: { entity: { id: 'pay_1', order_id: 'order_TEST1', amount: 59900 } } },
    });
    await request(app.server)
      .post('/api/payments/razorpay/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Razorpay-Signature', sign(WEBHOOK_SECRET, captured))
      .send(captured)
      .expect(200);
    expect(await prisma.refund.count({ where: { orderId: order.id } })).toBe(0);

    await request(app.server)
      .post('/api/payments/razorpay/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Razorpay-Signature', 'bad')
      .send(captured)
      .expect(400);

    // Refund through the gateway (default for an order paid online).
    const refundUrl = `/api/admin/orders/${order.id}/refunds`;
    const failing = jest
      .spyOn(gateway, 'refund')
      .mockRejectedValueOnce(new Error('Gateway timeout'));
    const r1 = await request(app.server)
      .post(refundUrl)
      .set(auth())
      .send({ amount: 100, reason: 'Late delivery' })
      .expect(201);
    await request(app.server)
      .post(`${refundUrl}/${r1.body.data.id}/process`)
      .set(auth())
      .send({})
      .expect(500);
    const afterFailure = await prisma.refund.findUniqueOrThrow({ where: { id: r1.body.data.id } });
    expect(afterFailure.status).toBe('PENDING'); // claim released, can be retried
    expect(afterFailure.note).toMatch(/Gateway timeout/);

    failing.mockResolvedValueOnce({ id: 'rfnd_1', status: 'processed' });
    const ok = await request(app.server)
      .post(`${refundUrl}/${r1.body.data.id}/process`)
      .set(auth())
      .send({})
      .expect(200);
    expect(ok.body.data).toMatchObject({
      status: 'PROCESSED',
      method: 'GATEWAY',
      gatewayRefundId: 'rfnd_1',
    });
    expect(failing).toHaveBeenLastCalledWith(
      expect.objectContaining({ gatewayPaymentId: 'pay_1', amount: 10000 }),
    );
    expect(
      (await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).paymentStatus,
    ).toBe('PARTIALLY_REFUNDED');
  });

  it('money that arrives after an order was cancelled is recorded and queued for refund', async () => {
    jest
      .spyOn(app.di.paymentGateway, 'createOrder')
      .mockResolvedValue({ id: 'order_LATE', amount: 59900, currency: 'INR' });
    const p = await product(500, 10);
    const checkout = await placeOrder(
      orderBody([{ productId: p.id, qty: 1 }], { paymentMethod: 'ONLINE' }),
    );
    const order = checkout.orders[0];
    await request(app.server)
      .post('/api/payments/razorpay/order')
      .send({ checkoutId: checkout.checkoutId })
      .expect(200);

    await setStatus(order.id, { orderStatus: 'CANCELLED' }).expect(200);
    // An unpaid order is cancelled without a refund.
    expect(await prisma.refund.count({ where: { orderId: order.id } })).toBe(0);

    const body = JSON.stringify({
      event: 'payment.captured',
      payload: { payment: { entity: { id: 'pay_late', order_id: 'order_LATE', amount: 59900 } } },
    });
    const res = await request(app.server)
      .post('/api/payments/razorpay/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Razorpay-Signature', sign(WEBHOOK_SECRET, body))
      .send(body)
      .expect(200);
    expect(res.body.data.handled).toBe(true);

    const after = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
      include: { refunds: true },
    });
    expect(after.paymentStatus).toBe('PAID');
    expect(after.refunds).toHaveLength(1);
    expect(Number(after.refunds[0].amount)).toBe(599);
    expect(after.refunds[0].status).toBe('PENDING');

    // A wrong amount is never treated as paid.
    const other = await placeOrder(
      orderBody([{ productId: p.id, qty: 1 }], { paymentMethod: 'ONLINE' }),
    );
    jest
      .spyOn(app.di.paymentGateway, 'createOrder')
      .mockResolvedValue({ id: 'order_SHORT', amount: 59900, currency: 'INR' });
    await request(app.server)
      .post('/api/payments/razorpay/order')
      .send({ checkoutId: other.checkoutId })
      .expect(200);
    const short = JSON.stringify({
      event: 'payment.captured',
      payload: { payment: { entity: { id: 'pay_short', order_id: 'order_SHORT', amount: 100 } } },
    });
    const mismatch = await request(app.server)
      .post('/api/payments/razorpay/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Razorpay-Signature', sign(WEBHOOK_SECRET, short))
      .send(short)
      .expect(200);
    expect(mismatch.body.data).toMatchObject({ handled: false, detail: 'amount mismatch' });
    expect(
      (await prisma.order.findUniqueOrThrow({ where: { id: other.orders[0].id } })).paymentStatus,
    ).toBe('PENDING');
  });

  it('inventory: shared stock list, adjustments with a ledger, never below zero, reconcile', async () => {
    const cat = await createCategoryViaApi(app, token, { store: 'dream-moto' });
    const plain = await createProductViaApi(app, token, cat.id, { price: 100, stock: 3 });
    const sized = await createProductViaApi(app, token, cat.id, {
      price: 100,
      variants: [
        { size: 'S', color: 'Black', stock: 2 },
        { size: 'M', color: 'Black', stock: 0 },
      ],
    });
    const plentiful = await createProductViaApi(app, token, cat.id, { price: 100, stock: 50 });

    const list = (q: string) =>
      request(app.server).get(`/api/admin/inventory?store=dream-moto&${q}`).set(auth()).expect(200);

    const low = await list('level=low&threshold=5');
    const lowIds = low.body.data.map((r: { productId: string }) => r.productId);
    expect(lowIds).toEqual(expect.arrayContaining([plain.id, sized.id]));
    expect(lowIds).not.toContain(plentiful.id);
    const out = await list('level=out');
    expect(out.body.data.map((r: { productId: string }) => r.productId)).toEqual([sized.id]);
    const plentifulSku = (await prisma.product.findUniqueOrThrow({ where: { id: plentiful.id } })).sku;
    const all = await list('level=all&search=' + encodeURIComponent(plentifulSku));
    expect(all.body.data).toHaveLength(1);

    const adjust = (body: Record<string, unknown>) =>
      request(app.server).post('/api/admin/inventory/adjust').set(auth()).send(body);

    const added = await adjust({ productId: plain.id, delta: 5, note: 'Delivery from supplier' }).expect(200);
    expect(added.body.data).toMatchObject({ stock: 8, productStock: 8 });
    await adjust({ productId: plain.id, delta: -20, note: 'Count' }).expect(400);
    expect(await stockOf(plain.id)).toBe(8);

    await adjust({ productId: sized.id, delta: 1, note: 'Needs a variant' }).expect(400);
    const sizeS = (
      await prisma.productVariant.findFirstOrThrow({ where: { productId: sized.id, size: 'S' } })
    ).id;
    const removed = await adjust({
      productId: sized.id,
      variantId: sizeS,
      delta: -1,
      note: 'Damaged in storage',
    }).expect(200);
    expect(removed.body.data).toMatchObject({ stock: 1, productStock: 1 });

    const ledger = await request(app.server)
      .get(`/api/admin/inventory/movements?store=dream-moto&productId=${plain.id}&reason=ADMIN_ADJUST`)
      .set(auth())
      .expect(200);
    expect(ledger.body.data[0]).toMatchObject({ delta: 5, balanceAfter: 8, note: 'Delivery from supplier' });

    // Simulate drift from outside the inventory service, then repair it.
    await prisma.product.update({ where: { id: sized.id }, data: { stock: 99 } });
    const drift = await request(app.server)
      .get('/api/admin/inventory/reconcile?store=dream-moto')
      .set(auth())
      .expect(200);
    expect(drift.body.data).toEqual([
      expect.objectContaining({ productId: sized.id, productStock: 99, variantTotal: 1 }),
    ]);
    const fixed = await request(app.server)
      .post(`/api/admin/inventory/reconcile/${sized.id}`)
      .set(auth())
      .expect(200);
    expect(fixed.body.data).toEqual({ productId: sized.id, before: 99, after: 1 });
    const clean = await request(app.server)
      .get('/api/admin/inventory/reconcile?store=dream-moto')
      .set(auth())
      .expect(200);
    expect(clean.body.data).toEqual([]);
    await request(app.server)
      .post(`/api/admin/inventory/reconcile/${plain.id}`)
      .set(auth())
      .expect(400); // no variants: nothing to derive from
  });

  it('a storefront-scoped admin cannot adjust stock shared with another storefront', async () => {
    const role = await request(app.server)
      .post('/api/admin/roles')
      .set(auth())
      .send({ name: 'Moto stock', permissions: ['inventory.read', 'inventory.adjust'] })
      .expect(201);
    await request(app.server)
      .post('/api/admin/users')
      .set(auth())
      .send({
        name: 'Moto Ops',
        email: 'moto-ops@dzone.test',
        password: 'Operator123!',
        roleId: role.body.data.id,
        allowedStores: ['dream-moto'],
      })
      .expect(201);
    const login = await request(app.server)
      .post('/api/admin/auth/login')
      .send({ email: 'moto-ops@dzone.test', password: 'Operator123!' })
      .expect(200);
    const scoped = { Authorization: `Bearer ${login.body.data.accessToken}` };

    const cat = await request(app.server)
      .post('/api/admin/categories')
      .set(auth())
      .send({ name: 'Shared', slug: 'shared', stores: ['dream-moto', 'd-zone'], status: 'Active' })
      .expect(201);
    const shared = await request(app.server)
      .post('/api/admin/products')
      .set(auth())
      .send({
        name: 'Shared Gloves',
        slug: 'shared-gloves',
        sku: 'SH-GLV',
        price: 900,
        stock: 4,
        image: 'https://cdn.example.com/g.jpg',
        categoryId: cat.body.data.id,
        stores: ['dream-moto', 'd-zone'],
      })
      .expect(201);
    const motoOnly = await request(app.server)
      .post('/api/admin/products')
      .set(auth())
      .send({
        name: 'Moto Gloves',
        slug: 'moto-gloves',
        sku: 'DM-GLV',
        price: 900,
        stock: 4,
        image: 'https://cdn.example.com/g.jpg',
        categoryId: cat.body.data.id,
        stores: ['dream-moto'],
      })
      .expect(201);

    await request(app.server)
      .post('/api/admin/inventory/adjust')
      .set(scoped)
      .send({ productId: shared.body.data.id, delta: 1, note: 'Restock' })
      .expect(403);
    await request(app.server)
      .post('/api/admin/inventory/adjust')
      .set(scoped)
      .send({ productId: motoOnly.body.data.id, delta: 1, note: "Restock" })
      .expect(200);
  });

  it('exports orders as CSV filtered by date and payment status, with spreadsheet formulas neutralised', async () => {
    const p = await product(1000, 10);
    await placeOrder(
      orderBody([{ productId: p.id, qty: 1 }], { customerName: '=HYPERLINK("http://evil")' }),
    );
    const today = new Date().toISOString().slice(0, 10);

    const csv = await request(app.server)
      .get(`/api/admin/orders/export?store=dream-moto&from=${today}&to=${today}`)
      .set(auth())
      .expect(200);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    const lines = csv.text.split('\n');
    expect(lines[0]).toContain('"Invoice Number"'.replace(/"/g, ''));
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('"\'=HYPERLINK(""http://evil"")"');

    const old = await request(app.server)
      .get('/api/admin/orders/export?from=2000-01-01&to=2000-01-02')
      .set(auth())
      .expect(200);
    expect(old.text.split('\n')).toHaveLength(1);

    const paidOnly = await request(app.server)
      .get(`/api/admin/orders/export?paymentStatus=PAID&from=${today}`)
      .set(auth())
      .expect(200);
    expect(paidOnly.text.split('\n')).toHaveLength(1);

    await request(app.server)
      .get('/api/admin/orders/export?from=2025-02-01&to=2025-01-01')
      .set(auth())
      .expect(400);
  });
});
