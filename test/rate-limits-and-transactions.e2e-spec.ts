import crypto from 'crypto';

import { prisma } from '../src/infrastructure/prisma';
import { type TestApp, buildTestApp, closeTestApp } from './helpers/build-app';
import { createCategoryViaApi, createProductViaApi } from './helpers/fixtures';
import { setupAdminUser } from './helpers/test-users';

const LIMITED = { 'x-test-rate-limit': 'on' };

/** Limits on public routes, and multi-step writes under simultaneous requests. */
describe('Rate limits & transactions (E2E)', () => {
  let app: TestApp;
  let token: string;
  let base: string;
  let ip = 0;

  beforeAll(async () => {
    process.env.RENDER = 'true';
    app = await buildTestApp();
    base = await app.listen({ port: 0, host: '127.0.0.1' });
  });
  afterAll(async () => {
    delete process.env.RENDER;
    await closeTestApp(app);
  });
  beforeEach(async () => {
    jest.restoreAllMocks();
    ({ accessToken: token } = await setupAdminUser(app));
    ip += 1;
  });

  const visitor = (n = 0) => ({ ...LIMITED, 'cf-connecting-ip': `10.${n}.0.${ip}` });
  const send = async (method: string, url: string, payload?: object, headers = {}) => {
    const res = await fetch(base + url, {
      method,
      headers: { ...(payload ? { 'content-type': 'application/json' } : {}), ...headers },
      body: payload && JSON.stringify(payload),
    });
    const text = await res.text();
    return { statusCode: res.status, headers: res.headers, json: () => JSON.parse(text) };
  };
  const post = (url: string, payload: object, headers = {}) => send('POST', url, payload, headers);
  const codes = (rs: Array<{ statusCode: number }>) => rs.map((r) => r.statusCode).sort();

  async function customer(email = 'race@dzone.test') {
    const r = await post('/api/auth/register', { email, password: 'Password123!', name: 'Race' });
    expect(r.statusCode).toBe(201);
    const d = r.json().data;
    return { auth: { authorization: `Bearer ${d.accessToken}` }, refreshToken: d.refreshToken as string, id: d.user.id as string };
  }
  async function product(stock = 10) {
    const cat = await createCategoryViaApi(app, token, { store: 'dream-moto' });
    return createProductViaApi(app, token, cat.id, { store: 'dream-moto', price: 400, stock });
  }
  async function order(productId: string, headers = {}, extra = {}) {
    const signedIn = 'authorization' in headers ? headers : { ...(await customer(`buyer-${(ip += 1)}@dzone.test`)).auth, ...headers };
    const r = await post('/api/orders', {
      customerName: 'Asha Menon', customerEmail: 'asha@dzone.test', customerPhone: '+919800000000',
      shippingAddress: { line1: '12 Marine Drive', city: 'Kochi', state: 'KL', postalCode: '682001', country: 'India' },
      paymentMethod: 'COD', originStore: 'dream-moto', items: [{ productId, qty: 1 }], ...extra,
    }, signedIn);
    expect(r.statusCode).toBe(201);
    return r.json().data as { checkoutId: string; orders: Array<{ id: string }> };
  }

  describe('rate limits', () => {
    it.each(['/api/auth/login', '/api/admin/auth/login'])('stops password guessing on one account: %s', async (url) => {
      const guess = (email: string) => post(url, { email, password: 'wrong-pass' }, visitor());
      for (let i = 0; i < 10; i += 1) expect((await guess('a@dzone.test')).statusCode).toBe(401);
      const blocked = await guess('A@dzone.test');
      expect(blocked.statusCode).toBe(429);
      expect(blocked.json()).toMatchObject({ code: 'RATE_LIMITED', message: 'Too many requests. Please try again in 15 minutes.' });
      expect((await guess('b@dzone.test')).statusCode).toBe(401);
    });

    it('sends one inbox at most three reset emails, whoever asks', async () => {
      jest.spyOn(app.di.emailService, 'isConfigured').mockReturnValue(true);
      const ask = (n: number) => post('/api/auth/forgot-password', { email: 'inbox@dzone.test' }, visitor(n));
      for (let i = 0; i < 3; i += 1) expect((await ask(i)).statusCode).toBe(200);
      expect((await ask(9)).statusCode).toBe(429);
    });

    it('counts each visitor separately, and one IPv6 network as one visitor', async () => {
      const contact = (address: string, xff = '1.1.1.1') =>
        post('/api/contact', {}, { ...LIMITED, 'cf-connecting-ip': address, 'x-forwarded-for': xff });
      for (let i = 0; i < 10; i += 1) expect((await contact('2001:db8::1', `9.9.9.${i}`)).statusCode).toBe(400);
      const blocked = await contact('2001:0db8:0:0:ffff::2');
      expect(blocked.statusCode).toBe(429);
      expect(blocked.headers.get('retry-after')).toBeTruthy();
      expect(blocked.headers.get('access-control-allow-origin')).toBe('*');
      expect((await contact('2001:db8:0:1::1')).statusCode).toBe(400);
      expect((await contact('8.8.8.8')).statusCode).toBe(400);
    });

    it.each([
      ['POST', '/api/orders', 20],
      ['POST', '/api/coupons/validate', 30],
      ['POST', '/api/payments/razorpay/order', 30],
      ['POST', '/api/payments/razorpay/verify', 30],
      ['GET', '/api/orders/track/NOPE-1', 30],
      ['POST', '/api/products/none/reviews', 10],
    ] as const)('limits %s %s to %i', async (method, url, max) => {
      const body = method === 'POST' ? {} : undefined;
      for (let i = 0; i < max; i += 1) expect((await send(method, url, body, visitor())).statusCode).not.toBe(429);
      expect((await send(method, url, body, visitor())).statusCode).toBe(429);
    });

    it('never limits payment and courier webhooks', async () => {
      for (const url of ['/api/payments/razorpay/webhook', '/api/logistics/tracking-hook']) {
        const rs = await Promise.all(Array.from({ length: 150 }, () => post(url, {}, visitor())));
        expect(codes(rs)).not.toContain(429);
      }
    });
  });

  describe('simultaneous requests', () => {
    it('a refresh token works once', async () => {
      const c = await customer();
      const rs = await Promise.all([1, 2, 3].map(() => post('/api/auth/refresh', { refreshToken: c.refreshToken })));
      expect(codes(rs)).toEqual([200, 401, 401]);
      expect(await prisma.refreshToken.count({ where: { userId: c.id, revokedAt: null } })).toBe(1);
    });

    it('a failed rotation leaves the old token usable', async () => {
      const c = await customer();
      jest.spyOn(app.di.refreshTokenRepo, 'create').mockRejectedValueOnce(new Error('database gone'));
      expect((await post('/api/auth/refresh', { refreshToken: c.refreshToken })).statusCode).toBe(500);
      expect((await post('/api/auth/refresh', { refreshToken: c.refreshToken })).statusCode).toBe(200);
    });

    it('two sign-ups with one email make one account', async () => {
      const body = { email: 'twice@dzone.test', password: 'Password123!', name: 'Twice' };
      const rs = await Promise.all([post('/api/auth/register', body), post('/api/auth/register', body)]);
      expect(codes(rs)).toEqual([201, 409]);
    });

    it('a password reset link works once', async () => {
      const c = await customer();
      await prisma.user.update({
        where: { id: c.id },
        data: { resetToken: crypto.createHash('sha256').update('raw').digest('hex'), resetExpires: new Date(Date.now() + 60_000) },
      });
      const rs = await Promise.all(
        ['NewPassword1!', 'NewPassword2!'].map((newPassword) => post('/api/auth/reset-password', { token: 'raw', newPassword })),
      );
      expect(codes(rs)).toEqual([200, 400]);
    });

    it('quick clicks add to one cart line', async () => {
      const p = await product();
      const headers = { 'x-cart-id': 'guest-quick-clicks' };
      const rs = await Promise.all(
        [1, 2, 3, 4].map(() => post('/api/cart/items', { productId: p.id, qty: 1, store: 'dream-moto' }, headers)),
      );
      expect(codes(rs)).toEqual([200, 200, 200, 200].map((c) => (rs[0].statusCode === 201 ? 201 : c)));
      const items = await prisma.cartItem.findMany({ where: { productId: p.id } });
      expect(items.map((i) => i.qty)).toEqual([4]);
    });

    it('two pay clicks share one gateway order', async () => {
      const p = await product();
      const o = await order(p.id, {}, { paymentMethod: 'ONLINE' });
      const gateway = app.di.paymentGateway;
      let n = 0;
      jest.spyOn(gateway, 'isConfigured').mockReturnValue(true);
      jest.spyOn(gateway, 'publicKey').mockReturnValue('rzp_test');
      jest.spyOn(gateway, 'createOrder').mockImplementation(async () => {
        n += 1;
        return { id: `order_${n}`, amount: 1, currency: 'INR' };
      });
      const rs = await Promise.all([1, 2].map(() => post('/api/payments/razorpay/order', { checkoutId: o.checkoutId })));
      expect(codes(rs)).toEqual([200, 200]);
      expect(rs[0].json().data.gatewayOrderId).toBe(rs[1].json().data.gatewayOrderId);
      expect(await prisma.payment.count({ where: { checkoutId: o.checkoutId } })).toBe(1);
    });

    it('cancelling while an admin ships ends in one consistent state', async () => {
      const c = await customer();
      const p = await product(10);
      for (let i = 0; i < 5; i += 1) {
        await prisma.product.update({ where: { id: p.id }, data: { stock: 10 } });
        const id = (await order(p.id, c.auth)).orders[0].id;
        const rs = await Promise.all([
          send('PATCH', `/api/orders/${id}/cancel`, {}, c.auth),
          send('PATCH', `/api/admin/orders/${id}/status`, { orderStatus: 'SHIPPED' }, { authorization: `Bearer ${token}` }),
        ]);
        expect(codes(rs)).toEqual([200, 400]);
        const { orderStatus } = await prisma.order.findUniqueOrThrow({ where: { id } });
        const { stock } = await prisma.product.findUniqueOrThrow({ where: { id: p.id } });
        expect([orderStatus, stock]).toEqual(rs[0].statusCode === 200 ? ['CANCELLED', 10] : ['SHIPPED', 9]);
      }
    });

    it('a delivery update that fails half way can be applied again', async () => {
      const p = await product();
      const id = (await order(p.id)).orders[0].id;
      const s = await prisma.shipment.create({
        data: { orderId: id, paymentMode: 'COD', awb: `AWB${ip}`, status: 'IN_TRANSIT', weightGrams: 500, lengthCm: 10, widthCm: 10, heightCm: 10 },
      });
      const deliver = async () => {
        const shipment = await app.di.shippingService.getForOrder(id);
        return app.di.shippingService.applyScans(shipment.shipment!, [{ rawStatus: 'Delivered', occurredAt: new Date(), location: null, description: null }], 'webhook');
      };
      jest.spyOn(app.di.orderRepo, 'addStatusEvent').mockRejectedValueOnce(new Error('database gone'));
      await expect(deliver()).rejects.toThrow('database gone');
      expect((await prisma.shipment.findUniqueOrThrow({ where: { id: s.id } })).status).toBe('IN_TRANSIT');
      await deliver();
      expect(await prisma.order.findUniqueOrThrow({ where: { id } })).toMatchObject({ orderStatus: 'DELIVERED', paymentStatus: 'PAID' });
    });
  });
});
