import crypto from 'crypto';

import request from 'supertest';

import { prisma } from '../src/infrastructure/prisma';
import { mapCarrierStatus } from '../src/routes/admin/orders/shippingService';
import { type TestApp, buildTestApp, closeTestApp } from './helpers/build-app';
import { createCategoryViaApi, createProductViaApi } from './helpers/fixtures';
import { customerAuthHeader, setupAdminUser } from './helpers/test-users';

const WEBHOOK_SECRET = 'test_webhook_secret';
const HOOK_TOKEN = 'sr-hook-token-123';

/**
 * Razorpay gaps (refund webhooks, reconciliation, unpaid expiry) and
 * Shiprocket delivery (pincode checks, booking, tracking, cancellation).
 * Provider HTTP calls are stubbed; everything else runs for real.
 */
describe('Payments go-live & Shiprocket shipping (E2E)', () => {
  let app: TestApp;
  let token: string;

  beforeAll(async () => {
    process.env.RAZORPAY_KEY_ID = 'rzp_test_key';
    process.env.RAZORPAY_KEY_SECRET = 'test_key_secret';
    process.env.RAZORPAY_WEBHOOK_SECRET = WEBHOOK_SECRET;
    process.env.SHIPROCKET_EMAIL = 'api@shop.test';
    process.env.SHIPROCKET_PASSWORD = 'secret';
    process.env.SHIPROCKET_PICKUP_LOCATION = 'Primary';
    process.env.SHIPROCKET_PICKUP_PINCODE = '682001';
    process.env.SHIPROCKET_WEBHOOK_TOKEN = HOOK_TOKEN;
    app = await buildTestApp();
  });

  afterAll(async () => {
    for (const k of [
      'RAZORPAY_KEY_ID',
      'RAZORPAY_KEY_SECRET',
      'RAZORPAY_WEBHOOK_SECRET',
      'SHIPROCKET_EMAIL',
      'SHIPROCKET_PASSWORD',
      'SHIPROCKET_PICKUP_LOCATION',
      'SHIPROCKET_PICKUP_PINCODE',
      'SHIPROCKET_WEBHOOK_TOKEN',
    ]) {
      delete process.env[k];
    }
    await closeTestApp(app);
  });

  let pinSeq = 0;
  /** A fresh pincode per call: pincode answers are cached for a day. */
  const freshPin = () => String(560001 + (pinSeq += 1));

  beforeEach(async () => {
    jest.restoreAllMocks();
    ({ accessToken: token } = await setupAdminUser(app));
    // Default: every pincode is serviceable, with and without COD.
    jest.spyOn(app.di.shippingProvider, 'serviceability').mockResolvedValue([
      { courierId: 10, name: 'Delhivery Surface', rate: 72, codAvailable: true, etaDays: 4, etd: null, rating: 4.2, recommended: true },
      { courierId: 22, name: 'Xpressbees', rate: 65, codAvailable: false, etaDays: 5, etd: null, rating: 3.9, recommended: false },
    ]);
  });

  const auth = () => ({ Authorization: `Bearer ${token}` });
  const sign = (payload: string) => crypto.createHmac('sha256', WEBHOOK_SECRET).update(payload).digest('hex');
  const provider = () => app.di.shippingProvider;

  const orderBody = (items: Array<Record<string, unknown>>, extra: Record<string, unknown> = {}, pin = '682001') => ({
    customerName: 'Asha Menon',
    customerEmail: 'asha@dzone.test',
    customerPhone: '+919800000000',
    shippingAddress: { line1: '12 Marine Drive', city: 'Kochi', state: 'KL', postalCode: pin, country: 'India' },
    paymentMethod: 'COD',
    originStore: 'dream-moto',
    items,
    ...extra,
  });

  async function product(price: number, stock = 20, weight?: number) {
    const cat = await createCategoryViaApi(app, token, { store: 'dream-moto' });
    const p = await createProductViaApi(app, token, cat.id, { store: 'dream-moto', price, stock });
    if (weight) {
      await request(app.server)
        .patch(`/api/admin/products/${p.id}`)
        .set(auth())
        .send({ shippingWeightGrams: weight, packageLengthCm: 30, packageWidthCm: 25, packageHeightCm: 20 })
        .expect(200);
    }
    return p;
  }

  async function placeOrder(body: Record<string, unknown>) {
    const res = await request(app.server).post('/api/orders').set(await customerAuthHeader(app)).send(body).expect(201);
    return res.body.data as {
      checkoutId: string;
      orders: Array<{ id: string; orderNumber: string; total: number; items: Array<{ id: string }> }>;
    };
  }

  const stockOf = async (id: string) => (await prisma.product.findUniqueOrThrow({ where: { id } })).stock;
  const hook = (body: Record<string, unknown>, tokenValue = HOOK_TOKEN) =>
    request(app.server).post('/api/logistics/tracking-hook').set('x-api-key', tokenValue).send(body);

  /** Books an order up to PICKUP_SCHEDULED with stubbed provider calls. */
  async function book(orderId: string, n = 1) {
    jest.spyOn(provider(), 'createOrder').mockResolvedValue({ providerOrderId: `SR${n}`, providerShipmentId: `SH${n}` });
    jest.spyOn(provider(), 'assignAwb').mockResolvedValue({ awb: `AWB${n}`, courierId: 10, courierName: 'Delhivery Surface', freightCharge: 72 });
    jest.spyOn(provider(), 'schedulePickup').mockResolvedValue({ scheduledAt: new Date() });
    jest.spyOn(provider(), 'label').mockResolvedValue(`https://labels.test/${n}.pdf`);
    await request(app.server).post(`/api/admin/orders/${orderId}/shipment`).set(auth()).send({}).expect(201);
    const res = await request(app.server).post(`/api/admin/orders/${orderId}/shipment/assign`).set(auth()).send({}).expect(200);
    return res.body.data;
  }

  // ---------------------------------------------------------------------------
  // Razorpay
  // ---------------------------------------------------------------------------

  it('records refund webhooks and alerts admins once when a gateway refund fails', async () => {
    const p = await product(500);
    const { orders } = await placeOrder(orderBody([{ productId: p.id, qty: 1 }]));
    const refund = await prisma.refund.create({
      data: { orderId: orders[0].id, amount: 100, reason: 'Damaged', status: 'PROCESSED', method: 'GATEWAY', gatewayRefundId: 'rfnd_A' },
    });

    const send = (event: string, id: string) => {
      const body = JSON.stringify({ event, payload: { refund: { entity: { id, payment_id: 'pay_1', amount: 10000, status: event.split('.')[1] } } } });
      return request(app.server)
        .post('/api/payments/razorpay/webhook')
        .set('Content-Type', 'application/json')
        .set('X-Razorpay-Signature', sign(body))
        .send(body);
    };

    await send('refund.failed', 'rfnd_A').expect(200);
    await send('refund.failed', 'rfnd_A').expect(200);
    const row = await prisma.refund.findUniqueOrThrow({ where: { id: refund.id } });
    expect(row.gatewayStatus).toBe('failed');
    expect(row.gatewayStatusAt).not.toBeNull();
    expect(await prisma.adminNotification.count({ where: { title: { startsWith: 'Refund failed' } } })).toBe(1);

    await send('refund.processed', 'rfnd_A').expect(200);
    expect((await prisma.refund.findUniqueOrThrow({ where: { id: refund.id } })).gatewayStatus).toBe('processed');

    // Admin order detail shows the gateway status.
    const detail = await request(app.server).get(`/api/admin/orders/${orders[0].id}`).set(auth()).expect(200);
    expect(detail.body.data.refunds[0]).toMatchObject({ gatewayRefundId: 'rfnd_A', gatewayStatus: 'processed' });
  });

  it('reconciles missed payments and cancels ONLINE orders unpaid past the window', async () => {
    const gateway = app.di.paymentGateway;
    const p = await product(400, 10);
    jest.spyOn(gateway, 'createOrder').mockResolvedValueOnce({ id: 'order_PAID', amount: 47200, currency: 'INR' });

    // A: paid at Razorpay but the webhook never came.
    const a = await placeOrder(orderBody([{ productId: p.id, qty: 1 }], { paymentMethod: 'ONLINE' }));
    await request(app.server).post('/api/payments/razorpay/order').send({ checkoutId: a.checkoutId }).expect(200);
    // B: abandoned, no gateway order at all.
    const b = await placeOrder(orderBody([{ productId: p.id, qty: 2 }], { paymentMethod: 'ONLINE' }));
    // C: a COD order is never expired.
    const c = await placeOrder(orderBody([{ productId: p.id, qty: 1 }]));
    expect(await stockOf(p.id)).toBe(6);

    const old = new Date(Date.now() - 3 * 3600_000);
    await prisma.order.updateMany({ where: { id: { in: [a.orders[0].id, b.orders[0].id, c.orders[0].id] } }, data: { createdAt: old } });
    await prisma.payment.updateMany({ where: { gatewayOrderId: 'order_PAID' }, data: { createdAt: new Date(Date.now() - 10 * 60_000) } });

    const fetch = jest.spyOn(gateway, 'fetchOrderPayments').mockImplementation(async (id) =>
      id === 'order_PAID' ? [{ id: 'pay_LATE', status: 'captured', amount: 47200 }] : [],
    );
    const result = await app.di.paymentService.reconcile();
    expect(result).toEqual({ captured: 1, expired: 1 });
    expect(fetch).toHaveBeenCalledWith('order_PAID');

    const [oa, ob, oc] = await Promise.all(
      [a, b, c].map((x) => prisma.order.findUniqueOrThrow({ where: { id: x.orders[0].id } })),
    );
    expect(oa).toMatchObject({ paymentStatus: 'PAID', orderStatus: 'CONFIRMED' });
    expect(ob).toMatchObject({ orderStatus: 'CANCELLED', paymentStatus: 'PENDING' });
    expect(ob.cancelReason).toMatch(/Payment not received within 60 minutes/);
    expect(oc.orderStatus).toBe('CONFIRMED');
    expect(await stockOf(p.id)).toBe(8); // B's two units are back
    const ev = await prisma.orderStatusEvent.findFirst({ where: { orderId: b.orders[0].id, toStatus: 'CANCELLED' } });
    expect(ev?.actor).toBe('SYSTEM');

    // When Razorpay can't be reached, nothing is cancelled.
    const d = await placeOrder(orderBody([{ productId: p.id, qty: 1 }], { paymentMethod: 'ONLINE' }));
    jest.spyOn(gateway, 'createOrder').mockResolvedValueOnce({ id: 'order_D', amount: 47200, currency: 'INR' });
    await request(app.server).post('/api/payments/razorpay/order').send({ checkoutId: d.checkoutId }).expect(200);
    await prisma.order.update({ where: { id: d.orders[0].id }, data: { createdAt: old } });
    fetch.mockRejectedValue(new Error('timeout'));
    const again = await app.di.paymentService.reconcile();
    expect(again.expired).toBe(0);
    // Still awaiting payment, not cancelled.
    expect((await prisma.order.findUniqueOrThrow({ where: { id: d.orders[0].id } })).orderStatus).toBe('PENDING');
  });

  it('confirms an online order only once its payment completes, and lets the customer retry a failed payment', async () => {
    const gateway = app.di.paymentGateway;
    const customer = await customerAuthHeader(app);
    const p = await product(400, 10);
    const pin = freshPin();
    const placed = await request(app.server)
      .post('/api/orders')
      .set(customer)
      .send(orderBody([{ productId: p.id, qty: 1 }], { paymentMethod: 'ONLINE' }, pin))
      .expect(201);
    const order = placed.body.data.orders[0];
    const { checkoutId } = placed.body.data;

    // Placed but unpaid: awaiting payment, stock held, no "New Order" alert yet.
    expect(order).toMatchObject({ orderStatus: 'PENDING', paymentStatus: 'PENDING', awaitingPayment: { lastError: null } });
    const payBy = new Date(order.awaitingPayment.payBy).getTime();
    expect(payBy - new Date(order.createdAt).getTime()).toBe(60 * 60_000);
    expect(await stockOf(p.id)).toBe(9);
    const newOrderAlerts = () => prisma.adminNotification.count({ where: { title: `New Order ${order.orderNumber}` } });
    expect(await newOrderAlerts()).toBe(0);
    const history = await prisma.orderStatusEvent.findMany({ where: { orderId: order.id }, orderBy: { createdAt: 'asc' } });
    expect(history.map((e) => [e.fromStatus, e.toStatus])).toEqual([[null, 'PENDING']]);

    // The admin can't move it forward while unpaid.
    const blocked = await request(app.server)
      .patch(`/api/admin/orders/${order.id}/status`)
      .set(auth())
      .send({ orderStatus: 'PROCESSING' })
      .expect(400);
    expect(blocked.body.message).toMatch(/waiting for its online payment/);

    // First attempt fails at the gateway; the order keeps waiting and shows why.
    const createGatewayOrder = jest.spyOn(gateway, 'createOrder').mockResolvedValue({ id: 'order_RETRY', amount: 47200, currency: 'INR' });
    await request(app.server).post('/api/payments/razorpay/order').send({ checkoutId }).expect(200);
    const failed = JSON.stringify({
      event: 'payment.failed',
      payload: { payment: { entity: { id: 'pay_F1', order_id: 'order_RETRY', amount: 47200, error_description: 'Payment declined by bank' } } },
    });
    await request(app.server)
      .post('/api/payments/razorpay/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Razorpay-Signature', sign(failed))
      .send(failed)
      .expect(200);
    const mine = await request(app.server).get(`/api/orders/${order.id}`).set(customer).expect(200);
    expect(mine.body.data).toMatchObject({ orderStatus: 'PENDING', awaitingPayment: { lastError: 'Payment declined by bank' } });
    const list = await request(app.server).get('/api/orders/my?store=dream-moto').set(customer).expect(200);
    expect(list.body.data.find((o: { id: string }) => o.id === order.id).awaitingPayment.lastError).toBe('Payment declined by bank');
    // The public tracking page shows the deadline but never the reason.
    const tracked = await request(app.server).get(`/api/orders/track/${order.orderNumber}`).expect(200);
    expect(tracked.body.data).toMatchObject({ orderStatus: 'PENDING', paymentMethod: 'ONLINE', awaitingPayment: { lastError: null } });

    // Retry reuses the same gateway order, then succeeds.
    const retry = await request(app.server).post('/api/payments/razorpay/order').send({ checkoutId }).expect(200);
    expect(retry.body.data.gatewayOrderId).toBe('order_RETRY');
    expect(createGatewayOrder).toHaveBeenCalledTimes(1);
    jest.spyOn(gateway, 'verifyPaymentSignature').mockReturnValue(true);
    const verified = await request(app.server)
      .post('/api/payments/razorpay/verify')
      .send({ razorpay_order_id: 'order_RETRY', razorpay_payment_id: 'pay_OK', razorpay_signature: 'sig' })
      .expect(200);
    expect(verified.body.data.paid).toBe(true);

    // Paid: confirmed once, announced once, even when the webhook repeats it.
    const captured = JSON.stringify({
      event: 'payment.captured',
      payload: { payment: { entity: { id: 'pay_OK', order_id: 'order_RETRY', amount: 47200 } } },
    });
    await request(app.server)
      .post('/api/payments/razorpay/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Razorpay-Signature', sign(captured))
      .send(captured)
      .expect(200);
    const paid = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(paid).toMatchObject({ orderStatus: 'CONFIRMED', paymentStatus: 'PAID' });
    expect(await newOrderAlerts()).toBe(1);
    const after = await prisma.orderStatusEvent.findMany({ where: { orderId: order.id }, orderBy: { createdAt: 'asc' } });
    expect(after.map((e) => [e.fromStatus, e.toStatus, e.actor])).toEqual([
      [null, 'PENDING', 'CUSTOMER'],
      ['PENDING', 'CONFIRMED', 'SYSTEM'],
    ]);
    const mineAfter = await request(app.server).get(`/api/orders/${order.id}`).set(customer).expect(200);
    expect(mineAfter.body.data.awaitingPayment).toBeNull();

    // COD is confirmed (and announced) straight away.
    const cod = await placeOrder(orderBody([{ productId: p.id, qty: 1 }], {}, pin));
    expect(cod.orders[0]).toMatchObject({ orderStatus: 'CONFIRMED' });
    expect(await prisma.adminNotification.count({ where: { title: `New Order ${cod.orders[0].orderNumber}` } })).toBe(1);
  });

  it('refuses a payment after the window, then expires the order, returning stock and the coupon use', async () => {
    const gateway = app.di.paymentGateway;
    const p = await product(400, 10);
    const coupon = await request(app.server)
      .post('/api/admin/coupons')
      .set(auth())
      .send({ code: `LATE${Date.now() % 100000}`, type: 'FIXED', value: 50, usageLimit: 1, store: 'dream-moto', expiryDate: new Date(Date.now() + 86_400_000).toISOString() })
      .expect(201);
    const code = coupon.body.data.code as string;
    const placed = await placeOrder(orderBody([{ productId: p.id, qty: 2 }], { paymentMethod: 'ONLINE', couponCode: code }));
    expect(await stockOf(p.id)).toBe(8);
    expect((await prisma.coupon.findUniqueOrThrow({ where: { code } })).usedCount).toBe(1);

    // Past the 60-minute window: no new payment can start.
    await prisma.order.update({ where: { id: placed.orders[0].id }, data: { createdAt: new Date(Date.now() - 61 * 60_000) } });
    const late = await request(app.server).post('/api/payments/razorpay/order').send({ checkoutId: placed.checkoutId }).expect(409);
    expect(late.body.message).toMatch(/time to pay for this order has ended/);

    // The reconcile job cancels it: stock and the coupon use come back.
    jest.spyOn(gateway, 'fetchOrderPayments').mockResolvedValue([]);
    const result = await app.di.paymentService.reconcile();
    expect(result.expired).toBeGreaterThanOrEqual(1);
    const row = await prisma.order.findUniqueOrThrow({ where: { id: placed.orders[0].id } });
    expect(row.orderStatus).toBe('CANCELLED');
    expect(row.cancelReason).toMatch(/Payment not received/);
    expect(await stockOf(p.id)).toBe(10);
    expect((await prisma.coupon.findUniqueOrThrow({ where: { code } })).usedCount).toBe(0);
    expect(await prisma.couponRedemption.count({ where: { orderId: placed.orders[0].id } })).toBe(0);
  });

  // ---------------------------------------------------------------------------
  // Checkout
  // ---------------------------------------------------------------------------

  it('checks pincodes at checkout and blocks undeliverable addresses and unavailable COD', async () => {
    const pin = freshPin();
    const check = await request(app.server).get(`/api/shipping/serviceability?pincode=${pin}`).expect(200);
    expect(check.body.data).toEqual({ pincode: pin, deliverable: true, codAvailable: true, etaDays: 4, checked: true });
    await request(app.server).get('/api/shipping/serviceability?pincode=12').expect(400);

    const p = await product(300);
    const svc = jest.spyOn(provider(), 'serviceability');

    // Nobody delivers here.
    svc.mockResolvedValue([]);
    const nowhere = freshPin();
    const res = await request(app.server).post('/api/orders').set(await customerAuthHeader(app)).send(orderBody([{ productId: p.id, qty: 1 }], {}, nowhere)).expect(400);
    expect(res.body.message).toMatch(/don't deliver to pincode/);

    // Delivered, but only prepaid.
    svc.mockResolvedValue([{ courierId: 22, name: 'Xpressbees', rate: 65, codAvailable: false, etaDays: 5, etd: null, rating: null, recommended: true }]);
    const prepaidOnly = freshPin();
    const cod = await request(app.server).post('/api/orders').set(await customerAuthHeader(app)).send(orderBody([{ productId: p.id, qty: 1 }], {}, prepaidOnly)).expect(400);
    expect(cod.body.message).toMatch(/Cash on delivery isn't available/);
    await placeOrder(orderBody([{ productId: p.id, qty: 1 }], { paymentMethod: 'ONLINE' }, prepaidOnly));

    // Courier API down: the order still goes through.
    svc.mockRejectedValue(new Error('down'));
    await placeOrder(orderBody([{ productId: p.id, qty: 1 }], {}, freshPin()));
    expect(await stockOf(p.id)).toBe(18);
  });

  it('quotes the courier price for the cart and pincode, and the order charges exactly that', async () => {
    const p = await product(300, 20, 1200);
    // No fixed delivery fee set by the admin: the courier price is charged.
    await prisma.storeSettings.upsert({
      where: { store: 'dream_moto' },
      update: { standardShippingFee: 0, freeShippingThreshold: 999 },
      create: { store: 'dream_moto', storeName: 'Dream Moto', standardShippingFee: 0, freeShippingThreshold: 999 },
    });
    const svc = jest.spyOn(provider(), 'serviceability');
    const quote = (pin: string, paymentMethod: string, qty = 1) =>
      request(app.server)
        .post('/api/shipping/quote')
        .send({ pincode: pin, paymentMethod, originStore: 'dream-moto', items: [{ productId: p.id, qty }] });

    // Prepaid: the recommended courier's price for the parcel's weight, rounded up.
    svc.mockResolvedValue([
      { courierId: 10, name: 'Delhivery Surface', rate: 72.4, codAvailable: true, etaDays: 4, etd: null, rating: 4.2, recommended: true },
      { courierId: 22, name: 'Xpressbees', rate: 65, codAvailable: false, etaDays: 5, etd: null, rating: 3.9, recommended: false },
    ]);
    const pin = freshPin();
    const online = await quote(pin, 'ONLINE').expect(200);
    expect(online.body.data).toMatchObject({
      pincode: pin,
      shippingFee: 73,
      etaDays: 4,
      stores: [{ store: 'dream-moto', subtotal: 300, shippingFee: 73, courierName: 'Delhivery Surface', courierPriced: true }],
    });
    expect(svc).toHaveBeenLastCalledWith({ deliveryPincode: pin, weightKg: 1.2, cod: false });
    const paidOnline = await placeOrder(orderBody([{ productId: p.id, qty: 1 }], { paymentMethod: 'ONLINE' }, pin));
    expect(paidOnline.orders[0].total).toBe(373);

    // COD: the recommended courier can't collect cash, so the cheapest one that can is charged.
    svc.mockResolvedValue([
      { courierId: 22, name: 'Xpressbees', rate: 65, codAvailable: false, etaDays: 5, etd: null, rating: 3.9, recommended: true },
      { courierId: 31, name: 'Ekart', rate: 95, codAvailable: true, etaDays: 3, etd: null, rating: 4, recommended: false },
      { courierId: 10, name: 'Delhivery Surface', rate: 88.1, codAvailable: true, etaDays: 4, etd: null, rating: 4.2, recommended: false },
    ]);
    const codPin = freshPin();
    const cod = await quote(codPin, 'COD').expect(200);
    expect(cod.body.data.shippingFee).toBe(89);
    expect(cod.body.data.stores[0].courierName).toBe('Delhivery Surface');
    const { orders } = await placeOrder(orderBody([{ productId: p.id, qty: 1 }], {}, codPin));
    const row = await prisma.order.findUniqueOrThrow({ where: { id: orders[0].id } });
    expect(Number(row.shippingFee)).toBe(89);
    expect(Number(row.total)).toBe(389);

    // At or above the free-shipping amount, delivery is free whatever the courier charges.
    const free = await quote(codPin, 'COD', 4).expect(200);
    expect(free.body.data).toMatchObject({ shippingFee: 0, stores: [{ subtotal: 1200, shippingFee: 0 }] });

    // A free-shipping amount of 0 turns free delivery off: the courier price is charged.
    await prisma.storeSettings.upsert({
      where: { store: 'dream_moto' },
      update: { freeShippingThreshold: 0 },
      create: { store: 'dream_moto', storeName: 'Dream Moto', freeShippingThreshold: 0 },
    });
    const noFree = await quote(codPin, 'COD', 4).expect(200);
    expect(noFree.body.data).toMatchObject({ shippingFee: 89, stores: [{ subtotal: 1200, freeShippingThreshold: 0, shippingFee: 89 }] });

    // A delivery fee set by the admin wins over the courier price.
    await prisma.storeSettings.update({ where: { store: 'dream_moto' }, data: { standardShippingFee: 60 } });
    const fixed = await quote(codPin, 'COD', 4).expect(200);
    expect(fixed.body.data).toMatchObject({ shippingFee: 60, stores: [{ shippingFee: 60, courierPriced: false }] });
    const fixedOrder = await placeOrder(orderBody([{ productId: p.id, qty: 4 }], {}, codPin));
    expect(fixedOrder.orders[0].total).toBe(1200 + 60);
    await prisma.storeSettings.update({ where: { store: 'dream_moto' }, data: { freeShippingThreshold: 999, standardShippingFee: 0 } });

    // Courier API down and no fixed fee: the fallback fee.
    svc.mockRejectedValue(new Error('down'));
    const flatPin = freshPin();
    const flat = await quote(flatPin, 'ONLINE').expect(200);
    expect(flat.body.data.stores[0]).toMatchObject({ courierPriced: false, shippingFee: 99 });
    const flatOrder = await placeOrder(orderBody([{ productId: p.id, qty: 1 }], { paymentMethod: 'ONLINE' }, flatPin));
    expect(flatOrder.orders[0].total).toBe(300 + 99);
    await prisma.storeSettings.update({ where: { store: 'dream_moto' }, data: { standardShippingFee: 99 } });

    await quote('12', 'ONLINE').expect(400);
  });

  it('lets the admin switch between a manual delivery price and the courier price', async () => {
    const auth = { Authorization: `Bearer ${token}` };
    const p = await product(300, 20, 1200);
    const svc = jest.spyOn(provider(), 'serviceability');
    svc.mockResolvedValue([
      { courierId: 10, name: 'Delhivery Surface', rate: 72.4, codAvailable: true, etaDays: 4, etd: null, rating: 4.2, recommended: true },
    ]);
    const save = (body: object) =>
      request(app.server).put('/api/admin/settings/dream-moto').set(auth).send({ freeShippingThreshold: 0, ...body }).expect(200);
    const fee = async (pin = freshPin()) =>
      (
        await request(app.server)
          .post('/api/shipping/quote')
          .send({ pincode: pin, paymentMethod: 'ONLINE', originStore: 'dream-moto', items: [{ productId: p.id, qty: 1 }] })
          .expect(200)
      ).body.data.stores[0];
    const publicSettings = async () =>
      (await request(app.server).get('/api/settings?store=dream-moto').expect(200)).body.data;

    // Courier price, although a manual price is saved.
    const saved = await save({ standardShippingFee: 60, shippingConfig: { priceMode: 'courier' } });
    expect(saved.body.data).toMatchObject({ standardShippingFee: 60, shippingConfig: { priceMode: 'courier' } });
    expect(await fee()).toMatchObject({ shippingFee: 73, courierPriced: true });
    expect((await publicSettings()).standardShippingFee).toBe(0);
    expect((await publicSettings()).shippingConfig).toBeUndefined();
    const { orders } = await placeOrder(orderBody([{ productId: p.id, qty: 1 }], { paymentMethod: 'ONLINE' }, freshPin()));
    expect(orders[0].total).toBe(373);

    // The courier API is down: the saved manual price is charged.
    svc.mockRejectedValueOnce(new Error('down'));
    expect(await fee()).toMatchObject({ shippingFee: 60, courierPriced: false });

    // Manual price; 0 means free delivery.
    await save({ shippingConfig: { priceMode: 'manual' } });
    expect(await fee()).toMatchObject({ shippingFee: 60, courierPriced: false });
    expect((await publicSettings()).standardShippingFee).toBe(60);
    await save({ standardShippingFee: 0, shippingConfig: { priceMode: 'manual' } });
    expect(await fee()).toMatchObject({ shippingFee: 0, courierPriced: false });

    // The admin can see the courier price in either mode.
    const pin = freshPin();
    const url = `/api/admin/settings/dream-moto/courier-price?pincode=${pin}&weightGrams=1500`;
    const preview = await request(app.server).get(url).set(auth).expect(200);
    expect(preview.body.data).toEqual({
      enabled: true,
      weightGrams: 1500,
      price: { rate: 73, courierName: 'Delhivery Surface', etaDays: 4 },
    });
    expect(svc).toHaveBeenLastCalledWith({ deliveryPincode: pin, weightKg: 1.5, cod: false });
    await request(app.server).get('/api/admin/settings/dream-moto/courier-price?pincode=12').set(auth).expect(400);
    await request(app.server).get(url).expect(401);

    await request(app.server)
      .put('/api/admin/settings/dream-moto')
      .set(auth)
      .send({ shippingConfig: { priceMode: 'other' } })
      .expect(400);
    await save({ freeShippingThreshold: 999, standardShippingFee: 99, shippingConfig: null });
  });

  // ---------------------------------------------------------------------------
  // Booking and tracking
  // ---------------------------------------------------------------------------

  it('books a parcel, then follows the courier to delivery (COD becomes paid)', async () => {
    const p = await product(800, 20, 1200);
    const { orders } = await placeOrder(orderBody([{ productId: p.id, qty: 2 }]));
    const orderId = orders[0].id;

    const view = await request(app.server).get(`/api/admin/orders/${orderId}/shipment`).set(auth()).expect(200);
    expect(view.body.data).toMatchObject({
      enabled: true,
      shipment: null,
      suggestedPackage: { weightGrams: 2400, lengthCm: 20, widthCm: 15, heightCm: 10 },
      missingWeights: [],
    });

    const createOrder = jest.spyOn(provider(), 'createOrder').mockResolvedValue({ providerOrderId: 'SR1', providerShipmentId: 'SH1' });
    const created = await request(app.server)
      .post(`/api/admin/orders/${orderId}/shipment`)
      .set(auth())
      .send({ package: { weightGrams: 2500, lengthCm: 32, widthCm: 26, heightCm: 22 } })
      .expect(201);
    expect(created.body.data.view.shipment).toMatchObject({ status: 'CREATED', providerShipmentId: 'SH1', weightGrams: 2500, paymentMode: 'COD' });
    // COD order: only COD-capable couriers, recommended first.
    expect(created.body.data.couriers.map((c: { courierId: number }) => c.courierId)).toEqual([10]);
    const sent = createOrder.mock.calls[0][0];
    expect(sent).toMatchObject({ orderNumber: orders[0].orderNumber, paymentMethod: 'COD', weightKg: 2.5, subTotal: orders[0].total });
    expect(sent.items[0]).toMatchObject({ units: 2 });
    expect(sent.items[0].sellingPrice * 2).toBeCloseTo(orders[0].total, 1);

    // Asking again returns the same booking.
    await request(app.server).post(`/api/admin/orders/${orderId}/shipment`).set(auth()).send({}).expect(201);
    expect(createOrder).toHaveBeenCalledTimes(1);

    jest.spyOn(provider(), 'assignAwb').mockResolvedValue({ awb: 'AWB777', courierId: 10, courierName: 'Delhivery Surface', freightCharge: 72 });
    jest.spyOn(provider(), 'schedulePickup').mockResolvedValue({ scheduledAt: new Date('2026-12-19T10:00:00Z') });
    jest.spyOn(provider(), 'label').mockResolvedValue('https://labels.test/AWB777.pdf');
    const assigned = await request(app.server).post(`/api/admin/orders/${orderId}/shipment/assign`).set(auth()).send({ courierId: 10 }).expect(200);
    expect(assigned.body.data.warnings).toEqual([]);
    expect(assigned.body.data.shipment).toMatchObject({
      status: 'PICKUP_SCHEDULED',
      awb: 'AWB777',
      courierName: 'Delhivery Surface',
      freightCharge: 72,
      labelUrl: 'https://labels.test/AWB777.pdf',
      trackingUrl: 'https://shiprocket.co/tracking/AWB777',
    });

    let order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    expect(order).toMatchObject({ orderStatus: 'PROCESSING', courier: 'Delhivery Surface', awb: 'AWB777', trackingUrl: 'https://shiprocket.co/tracking/AWB777', currentStage: 3 });

    // Webhook: wrong token refused; unknown AWB ignored.
    await hook({ awb: 'AWB777', current_status: 'DELIVERED' }, 'nope').expect(401);
    await hook({ awb: 'OTHER', current_status: 'DELIVERED' }).expect(200);

    // Shiprocket's "Test Webhook": any body shape and a GET probe get through.
    const url = '/api/logistics/tracking-hook';
    await request(app.server).get(url).expect(200);
    await request(app.server).post(url).set('x-api-key', HOOK_TOKEN).set('Content-Type', 'application/json').expect(200);
    await request(app.server).post(url).set('x-api-key', HOOK_TOKEN).set('Content-Type', 'application/json').send('not json').expect(200);
    await request(app.server).post(url).set('x-api-key', HOOK_TOKEN).type('form').send('awb=OTHER').expect(200);
    await request(app.server).post(url).set('x-api-key', HOOK_TOKEN).set('Content-Type', 'text/plain').send('ping').expect(200);
    await request(app.server).post(url).set('Authorization', `Bearer ${HOOK_TOKEN}`).send({}).expect(200);
    await request(app.server).post(url).set('Authorization', HOOK_TOKEN).send({}).expect(200);
    await request(app.server).post(url).set('Authorization', 'Bearer nope').send({}).expect(401);
    await request(app.server).post(url).send({}).expect(401);

    await hook({
      awb: 'AWB777',
      current_status: 'IN TRANSIT',
      current_timestamp: '19 12 2026 18:00:00',
      scans: [
        { date: '2026-12-19 15:00:00', status: 'PICKED UP', activity: 'Shipment picked up', location: 'Kochi' },
        { date: '2026-12-19 18:00:00', 'sr-status-label': 'IN TRANSIT', activity: 'In transit', location: 'Kochi Hub' },
      ],
    }).expect(200);
    order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    expect(order.orderStatus).toBe('SHIPPED');
    const shipped = await prisma.shipment.findFirstOrThrow({ where: { orderId } });
    expect(shipped.status).toBe('IN_TRANSIT');
    expect(shipped.pickedUpAt).not.toBeNull();

    // A shipped COD order can't be cancelled any more.
    await request(app.server).patch(`/api/admin/orders/${orderId}/status`).set(auth()).send({ orderStatus: 'CANCELLED' }).expect(400);
    await request(app.server).post(`/api/admin/orders/${orderId}/shipment/cancel`).set(auth()).expect(409);

    const delivered = {
      awb: 'AWB777',
      current_status: 'DELIVERED',
      current_timestamp: '20 12 2026 11:30:00',
      scans: [{ date: '2026-12-20 11:30:00', status: 'DELIVERED', activity: 'Delivered to consignee', location: 'Kochi' }],
    };
    await hook(delivered).expect(200);
    const events = await prisma.shipmentEvent.count();
    await hook(delivered).expect(200); // repeat: nothing new
    expect(await prisma.shipmentEvent.count()).toBe(events);
    // A late, older scan does not move it back.
    await hook({ awb: 'AWB777', current_status: 'OUT FOR DELIVERY', current_timestamp: '20 12 2026 09:00:00' }).expect(200);

    order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    expect(order).toMatchObject({ orderStatus: 'DELIVERED', paymentStatus: 'PAID', currentStage: 5 });
    expect((await prisma.shipment.findFirstOrThrow({ where: { orderId } })).status).toBe('DELIVERED');
    const history = await prisma.orderStatusEvent.findMany({
      where: { orderId, actor: 'SYSTEM' },
      orderBy: { createdAt: 'asc' },
    });
    expect(history.map((h) => h.toStatus)).toEqual(['PROCESSING', 'SHIPPED', 'DELIVERED']);

    // The public tracking page has the real courier, AWB and link.
    const track = await request(app.server).get(`/api/orders/track/${orders[0].orderNumber}`).expect(200);
    expect(track.body.data).toMatchObject({ courier: 'Delhivery Surface', awb: 'AWB777', trackingUrl: 'https://shiprocket.co/tracking/AWB777', currentStage: 5 });
    expect(track.body.data.trackingStages).toHaveLength(5);
  });

  it('cancels a booking with the order before pickup, and refuses unpaid online orders', async () => {
    const p = await product(500, 10);
    const { orders } = await placeOrder(orderBody([{ productId: p.id, qty: 1 }]));
    await book(orders[0].id, 2);
    // ₹500 item + ₹72 courier delivery, COD: items 500 + shipping 72 = the 572 collected.
    const booked = jest.mocked(provider().createOrder).mock.calls.at(-1)![0];
    expect(booked).toMatchObject({ subTotal: 500, shippingCharges: 72, storeName: expect.stringMatching(/dream moto/i) });
    expect(booked.items[0].sellingPrice).toBe(500);
    const cancel = jest.spyOn(provider(), 'cancel').mockResolvedValue();

    await request(app.server)
      .patch(`/api/admin/orders/${orders[0].id}/status`)
      .set(auth())
      .send({ orderStatus: 'CANCELLED', cancelReason: 'Customer changed mind' })
      .expect(200);
    expect(cancel).toHaveBeenCalledWith(['SR2']);
    expect((await prisma.shipment.findFirstOrThrow({ where: { orderId: orders[0].id } })).status).toBe('CANCELLED');
    expect(await stockOf(p.id)).toBe(10);

    // Cancelling just the booking keeps the order and lets it be booked again.
    const second = await placeOrder(orderBody([{ productId: p.id, qty: 1 }]));
    await book(second.orders[0].id, 3);
    await request(app.server).post(`/api/admin/orders/${second.orders[0].id}/shipment/cancel`).set(auth()).expect(200);
    let o = await prisma.order.findUniqueOrThrow({ where: { id: second.orders[0].id } });
    expect(o).toMatchObject({ orderStatus: 'PROCESSING', awb: null, courier: null, trackingUrl: null });
    const rebook = jest.spyOn(provider(), 'createOrder').mockResolvedValue({ providerOrderId: 'SR4', providerShipmentId: 'SH4' });
    await request(app.server).post(`/api/admin/orders/${second.orders[0].id}/shipment`).set(auth()).send({}).expect(201);
    expect(rebook.mock.calls.at(-1)![0].orderNumber).toBe(`${second.orders[0].orderNumber}-R1`);

    // Unpaid ONLINE orders wait for payment.
    jest.spyOn(app.di.paymentGateway, 'createOrder').mockResolvedValue({ id: 'order_X', amount: 57200, currency: 'INR' });
    const online = await placeOrder(orderBody([{ productId: p.id, qty: 1 }], { paymentMethod: 'ONLINE' }));
    const res = await request(app.server).post(`/api/admin/orders/${online.orders[0].id}/shipment`).set(auth()).send({}).expect(409);
    expect(res.body.message).toMatch(/not been paid/);
    o = await prisma.order.findUniqueOrThrow({ where: { id: online.orders[0].id } });
    expect(o.orderStatus).toBe('PENDING');
  });

  it('handles returns to origin, polls silent shipments, and bulk-books orders', async () => {
    const p = await product(500, 20);
    const a = await placeOrder(orderBody([{ productId: p.id, qty: 1 }]));
    await book(a.orders[0].id, 5);
    await hook({ awb: 'AWB5', current_status: 'RTO INITIATED', current_timestamp: '21 12 2026 10:00:00' }).expect(200);
    expect(await prisma.adminNotification.count({ where: { title: { startsWith: 'Parcel returning' } } })).toBe(1);
    // Returning parcel: the order can't be cancelled until it is back.
    await request(app.server).patch(`/api/admin/orders/${a.orders[0].id}/status`).set(auth()).send({ orderStatus: 'CANCELLED' }).expect(400);
    await hook({ awb: 'AWB5', current_status: 'RTO DELIVERED', current_timestamp: '23 12 2026 10:00:00' }).expect(200);
    await request(app.server).patch(`/api/admin/orders/${a.orders[0].id}/status`).set(auth()).send({ orderStatus: 'CANCELLED', cancelReason: 'Returned to origin' }).expect(200);
    expect(await stockOf(p.id)).toBe(20);

    // Polling picks up a shipment whose webhook never came.
    const b = await placeOrder(orderBody([{ productId: p.id, qty: 1 }]));
    await book(b.orders[0].id, 6);
    await prisma.shipment.updateMany({ where: { awb: 'AWB6' }, data: { lastEventAt: new Date(Date.now() - 12 * 3600_000) } });
    jest.spyOn(provider(), 'track').mockResolvedValue({
      currentStatus: 'OUT FOR DELIVERY',
      etd: new Date('2026-12-24T12:00:00Z'),
      scans: [{ rawStatus: 'PICKED UP', occurredAt: new Date(), location: 'Kochi', description: null }],
    });
    expect(await app.di.shippingService.pollStale()).toBe(1);
    const polled = await prisma.shipment.findFirstOrThrow({ where: { awb: 'AWB6' } });
    expect(polled).toMatchObject({ status: 'OUT_FOR_DELIVERY' });
    expect(polled.lastPolledAt).not.toBeNull();
    expect(polled.estimatedDelivery?.toISOString()).toBe('2026-12-24T12:00:00.000Z');
    expect((await prisma.order.findUniqueOrThrow({ where: { id: b.orders[0].id } })).orderStatus).toBe('SHIPPED');

    // Bulk: one ships, one fails (cancelled order), with one combined label.
    const c = await placeOrder(orderBody([{ productId: p.id, qty: 1 }]));
    const d = await placeOrder(orderBody([{ productId: p.id, qty: 1 }]));
    await request(app.server).patch(`/api/admin/orders/${d.orders[0].id}/status`).set(auth()).send({ orderStatus: 'CANCELLED' }).expect(200);
    jest.spyOn(provider(), 'createOrder').mockResolvedValue({ providerOrderId: 'SR9', providerShipmentId: 'SH9' });
    jest.spyOn(provider(), 'assignAwb').mockResolvedValue({ awb: 'AWB9', courierId: 10, courierName: 'Delhivery Surface', freightCharge: 70 });
    const label = jest.spyOn(provider(), 'label').mockResolvedValue('https://labels.test/bulk.pdf');
    const bulk = await request(app.server)
      .post('/api/admin/orders/shipments/bulk')
      .set(auth())
      .send({ orderIds: [c.orders[0].id, d.orders[0].id] })
      .expect(200);
    expect(bulk.body.data.results).toEqual([
      { orderId: c.orders[0].id, ok: true, awb: 'AWB9' },
      { orderId: d.orders[0].id, ok: false, error: 'This order is cancelled' },
    ]);
    expect(bulk.body.data.labelUrl).toBe('https://labels.test/bulk.pdf');
    expect(label).toHaveBeenLastCalledWith(['SH9']);
  });

  it('maps courier statuses and enforces order permissions and storefront scope', async () => {
    expect(mapCarrierStatus('Undelivered')).toBe('UNDELIVERED');
    expect(mapCarrierStatus('RTO In Transit')).toBe('RTO_INITIATED');
    expect(mapCarrierStatus('RTO Delivered')).toBe('RTO_DELIVERED');
    expect(mapCarrierStatus('Out For Delivery')).toBe('OUT_FOR_DELIVERY');
    expect(mapCarrierStatus('Pickup Scheduled')).toBe('PICKUP_SCHEDULED');
    expect(mapCarrierStatus('Shipped')).toBe('IN_TRANSIT');
    expect(mapCarrierStatus('Canceled')).toBe('CANCELLED');
    expect(mapCarrierStatus('Something new')).toBeNull();

    const p = await product(500, 10);
    const { orders } = await placeOrder(orderBody([{ productId: p.id, qty: 1 }]));

    const makeAdmin = async (email: string, permissions: string[], allowedStores: string[] = []) => {
      const role = await request(app.server).post('/api/admin/roles').set(auth()).send({ name: `Role ${email}`, permissions }).expect(201);
      await request(app.server)
        .post('/api/admin/users')
        .set(auth())
        .send({ name: 'Ops', email, password: 'Operator123!', roleId: role.body.data.id, allowedStores })
        .expect(201);
      const login = await request(app.server).post('/api/admin/auth/login').send({ email, password: 'Operator123!' }).expect(200);
      return { Authorization: `Bearer ${login.body.data.accessToken}` };
    };

    const reader = await makeAdmin('reader@dzone.test', ['orders.read']);
    await request(app.server).get(`/api/admin/orders/${orders[0].id}/shipment`).set(reader).expect(200);
    await request(app.server).post(`/api/admin/orders/${orders[0].id}/shipment`).set(reader).send({}).expect(403);

    const decore = await makeAdmin('decore@dzone.test', ['orders.read', 'orders.update'], ['dream-decore']);
    await request(app.server).post(`/api/admin/orders/${orders[0].id}/shipment`).set(decore).send({}).expect(403);
    const bulk = await request(app.server).post('/api/admin/orders/shipments/bulk').set(decore).send({ orderIds: [orders[0].id] }).expect(200);
    expect(bulk.body.data.results[0]).toMatchObject({ ok: false, error: 'Outside your storefronts' });
  });
});
