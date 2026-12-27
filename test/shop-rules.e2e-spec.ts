import request from 'supertest';

import { prisma } from '../src/infrastructure/prisma';
import { type TestApp, buildTestApp, closeTestApp } from './helpers/build-app';
import { createCategoryViaApi, createProductViaApi } from './helpers/fixtures';
import { setupAdminUser } from './helpers/test-users';

/** Rules around accounts, orders, reviews and returns that protect shoppers and the shop. */
describe('Shop rules (E2E)', () => {
  let app: TestApp;
  let admin: { Authorization: string };
  let seq = 0;

  beforeAll(async () => {
    app = await buildTestApp();
  });
  afterAll(async () => {
    await closeTestApp(app);
  });
  beforeEach(async () => {
    admin = { Authorization: `Bearer ${(await setupAdminUser(app)).accessToken}` };
  });

  const PASSWORD = 'Password123!';
  async function signUp(over: object = {}) {
    seq += 1;
    const email = `rules-${seq}@dzone.test`;
    const res = await request(app.server)
      .post('/api/auth/register')
      .send({ email, password: PASSWORD, name: 'Asha Menon', phone: '9800000000', ...over })
      .expect(201);
    return {
      id: res.body.data.user.id as string,
      email,
      auth: { Authorization: `Bearer ${res.body.data.accessToken}` },
      refreshToken: res.body.data.refreshToken as string,
    };
  }
  async function product(over: Parameters<typeof createProductViaApi>[3] = {}) {
    const token = admin.Authorization.slice(7);
    const cat = await createCategoryViaApi(app, token);
    seq += 1;
    return createProductViaApi(app, token, cat.id, {
      name: `Rules product ${seq}`, slug: `rules-${seq}`, sku: `RULES-${seq}`, price: 500, stock: 20, ...over,
    });
  }
  const order = (auth: Record<string, string>, items: object[], over: object = {}) =>
    request(app.server).post('/api/orders').set(auth).send({
      customerName: 'Asha Menon', customerEmail: 'asha@dzone.test', customerPhone: '+919800000000',
      shippingAddress: { line1: '12 Marine Drive', city: 'Kochi', state: 'KL', postalCode: '682001', country: 'India' },
      paymentMethod: 'COD', originStore: 'dream-moto', items, ...over,
    });
  const setStatus = (id: string, orderStatus: string) =>
    request(app.server).patch(`/api/admin/orders/${id}/status`).set(admin).send({ orderStatus });

  it('a blocked customer cannot sign in, refresh, or use a token they already have', async () => {
    const c = await signUp();
    const p = await product();
    await request(app.server).patch(`/api/admin/customers/${c.id}`).set(admin).send({ status: 'BLOCKED' }).expect(200);

    const login = await request(app.server).post('/api/auth/login').send({ email: c.email, password: PASSWORD }).expect(403);
    expect(login.body.message).toMatch(/blocked/i);
    await request(app.server).post('/api/auth/login').send({ email: c.email, password: 'wrong-one' }).expect(401);
    await request(app.server).post('/api/auth/refresh').send({ refreshToken: c.refreshToken }).expect(401);
    await order(c.auth, [{ productId: p.id, qty: 1 }]).expect(403);
    await request(app.server).get('/api/orders/my').set(c.auth).expect(403);

    await request(app.server).patch(`/api/admin/customers/${c.id}`).set(admin).send({ status: 'ACTIVE' }).expect(200);
    await order(c.auth, [{ productId: p.id, qty: 1 }]).expect(201);
  });

  it('customer tokens expire, and old ones without an expiry stop working after 30 days', async () => {
    const c = await signUp();
    const payload = app.jwt.decode<{ exp: number; iat: number }>(c.auth.Authorization.slice(7))!;
    expect(payload.exp - payload.iat).toBe(24 * 60 * 60);

    const old = app.jwt.sign({ sub: c.id, email: c.email, role: 'USER', iat: Math.floor(Date.now() / 1000) - 31 * 86400 });
    await request(app.server).get('/api/orders/my').set({ Authorization: `Bearer ${old}` }).expect(401);
  });

  it('saves the phone number and refuses weak passwords and bad phones in plain words', async () => {
    const c = await signUp();
    const me = await request(app.server).get('/api/account/me').set(c.auth).expect(200);
    expect(me.body.data).toMatchObject({ phone: '9800000000', emailVerified: false });

    const bad = (body: object) =>
      request(app.server).post('/api/auth/register').send({ email: 'x@dzone.test', password: PASSWORD, name: 'X', ...body }).expect(400);
    expect((await bad({ password: '12345' })).body.message).toBe('Password must be at least 8 characters');
    expect((await bad({ password: '11111111' })).body.message).toMatch(/harder to guess/);
    for (const password of ['password', 'Password123', '12345678', 'qwertyuiop']) {
      expect((await bad({ password })).body.message).toMatch(/too common/);
    }
    expect((await bad({ phone: 'abcdef' })).body.message).toMatch(/10-digit mobile/);
    expect((await bad({ email: 'nope' })).body.message).toBe('Please enter a valid email');
  });

  it('changes a password only with the current one, and ends other sessions', async () => {
    const c = await signUp();
    const change = (currentPassword: string, newPassword: string) =>
      request(app.server).post('/api/auth/change-password').set(c.auth).send({ currentPassword, newPassword });
    await change('not-this-one', 'NewPassword456!').expect(400);
    await change(PASSWORD, PASSWORD).expect(400);
    const done = await change(PASSWORD, 'NewPassword456!').expect(200);
    await request(app.server).post('/api/auth/refresh').send({ refreshToken: c.refreshToken }).expect(401);
    await request(app.server).post('/api/auth/refresh').send({ refreshToken: done.body.data.refreshToken }).expect(200);
    await request(app.server).post('/api/auth/login').send({ email: c.email, password: PASSWORD }).expect(401);
    await request(app.server).post('/api/auth/login').send({ email: c.email, password: 'NewPassword456!' }).expect(200);
  });

  it('refuses a bad phone, a bad pincode and a missing size', async () => {
    const c = await signUp();
    const p = await product({ variants: [{ size: '1', stock: 5 }, { size: '4', price: 1800, stock: 5 }] });
    const line = { productId: p.id, qty: 1, size: '1' };
    expect((await order(c.auth, [line], { customerPhone: 'abcdef' }).expect(400)).body.message).toMatch(/mobile number/);
    const address = { line1: 'x', city: 'Kochi', state: 'KL', postalCode: 'xx', country: 'India' };
    expect((await order(c.auth, [line], { shippingAddress: address }).expect(400)).body.message).toMatch(/6-digit pincode/);
    expect((await order(c.auth, [{ productId: p.id, qty: 1 }]).expect(400)).body.message).toMatch(/Choose a size/);
    await order(c.auth, [line]).expect(201);
  });

  it('an order never goes back to an earlier status', async () => {
    const c = await signUp();
    const p = await product();
    const id = (await order(c.auth, [{ productId: p.id, qty: 1 }]).expect(201)).body.data.orders[0].id;
    await setStatus(id, 'SHIPPED').expect(200);
    await setStatus(id, 'CONFIRMED').expect(400);
    await setStatus(id, 'DELIVERED').expect(200);
    for (const s of ['PENDING', 'SHIPPED', 'CANCELLED']) await setStatus(id, s).expect(400);
  });

  it('limits a coupon per customer, giving the use back when the order is cancelled', async () => {
    const c = await signUp();
    const other = await signUp();
    const p = await product();
    const coupon = (body: object) =>
      request(app.server).post('/api/admin/coupons').set(admin)
        .send({ type: 'FIXED', value: 50, expiryDate: new Date(Date.now() + 86400000), ...body }).expect(201);
    expect((await coupon({ code: 'ONCE' })).body.data.perCustomerLimit).toBe(1);
    await coupon({ code: 'OFTEN', perCustomerLimit: null });
    const use = (who: typeof c, couponCode: string) =>
      order(who.auth, [{ productId: p.id, qty: 1 }], { couponCode, customerEmail: who.email });

    const first = (await use(c, 'ONCE').expect(201)).body.data.orders[0].id;
    expect((await use(c, 'ONCE').expect(400)).body.message).toMatch(/already used/);
    await request(app.server).post('/api/coupons/validate').set(c.auth)
      .send({ code: 'ONCE', store: 'dream-moto', subtotal: 500 }).expect(400);
    expect((await prisma.coupon.findUniqueOrThrow({ where: { code: 'ONCE' } })).usedCount).toBe(1);
    await use(other, 'ONCE').expect(201);
    await request(app.server).patch(`/api/orders/${first}/cancel`).set(c.auth).send({}).expect(200);
    await use(c, 'ONCE').expect(201);

    await use(c, 'OFTEN').expect(201);
    await use(c, 'OFTEN').expect(201);

    const both = await Promise.all([use(other, 'ONCE'), use(other, 'ONCE')]);
    expect(both.map((r) => r.status)).toEqual([400, 400]);
    const fresh = await signUp();
    const race = await Promise.all([use(fresh, 'ONCE'), use(fresh, 'ONCE'), use(fresh, 'ONCE')]);
    expect(race.map((r) => r.status).sort()).toEqual([201, 400, 400]);
  });

  it('takes one review per customer, and only after delivery', async () => {
    const c = await signUp();
    const p = await product();
    const review = (auth: Record<string, string>) =>
      request(app.server).post(`/api/products/${p.id}/reviews`).set(auth).send({ rating: 5, comment: 'Good' });
    await review({}).expect(401);
    await review(c.auth).expect(403);
    const id = (await order(c.auth, [{ productId: p.id, qty: 1 }]).expect(201)).body.data.orders[0].id;
    await review(c.auth).expect(403);
    await setStatus(id, 'DELIVERED').expect(200);
    expect((await review(c.auth).expect(201)).body.data.authorName).toBe('Asha Menon');
    await review(c.auth).expect(409);
  });

  it('explains why a product with orders cannot be deleted', async () => {
    const c = await signUp();
    const p = await product();
    await order(c.auth, [{ productId: p.id, qty: 1 }]).expect(201);
    const res = await request(app.server).delete(`/api/admin/products/${p.id}`).set(admin).expect(409);
    expect(res.body.message).toMatch(/Archived/);
  });

  it('handles a return from request to completion, once, within the window', async () => {
    const c = await signUp();
    const stranger = await signUp();
    const p = await product();
    const id = (await order(c.auth, [{ productId: p.id, qty: 1 }]).expect(201)).body.data.orders[0].id;
    const ask = (auth: Record<string, string>, reason = 'Wrong size') =>
      request(app.server).post(`/api/orders/${id}/return`).set(auth).send({ reason });
    await ask(c.auth).expect(400);
    await setStatus(id, 'DELIVERED').expect(200);
    await ask(stranger.auth).expect(404);
    await ask(c.auth, '').expect(400);

    const mine = async () => (await request(app.server).get('/api/orders/my').set(c.auth).expect(200)).body.data[0];
    expect((await mine()).returnBy).toBeTruthy();
    await prisma.orderStatusEvent.updateMany({
      where: { orderId: id, toStatus: 'DELIVERED' }, data: { createdAt: new Date(Date.now() - 8 * 86400000) },
    });
    expect((await mine()).returnBy).toBeNull();
    await ask(c.auth).expect(400);
    await prisma.orderStatusEvent.updateMany({
      where: { orderId: id, toStatus: 'DELIVERED' }, data: { createdAt: new Date() },
    });

    const results = await Promise.all([ask(c.auth), ask(c.auth)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);

    const list = await request(app.server).get('/api/admin/returns?status=REQUESTED').set(admin).expect(200);
    expect(list.body.data).toHaveLength(1);
    const returnId = list.body.data[0].id;
    const decide = (status: string) =>
      request(app.server).patch(`/api/admin/returns/${returnId}`).set(admin).send({ status, note: 'Pickup on Monday' });
    await decide('COMPLETED').expect(409);
    await decide('APPROVED').expect(200);
    await decide('COMPLETED').expect(200);
    await decide('REJECTED').expect(409);
    expect((await mine()).returnRequest).toMatchObject({ status: 'COMPLETED', adminNote: 'Pickup on Monday' });
    await request(app.server).get('/api/admin/returns').set(c.auth).expect(403);
  });

  it('gives a customer the invoice of their own order only', async () => {
    const c = await signUp();
    const stranger = await signUp();
    const p = await product();
    const id = (await order(c.auth, [{ productId: p.id, qty: 1 }]).expect(201)).body.data.orders[0].id;
    const pdf = await request(app.server).get(`/api/orders/${id}/invoice`).set(c.auth).expect(200);
    expect(pdf.headers['content-type']).toMatch(/pdf/);
    await request(app.server).get(`/api/orders/${id}/invoice`).set(stranger.auth).expect(403);
    await request(app.server).get(`/api/orders/${id}/invoice`).expect(401);
  });

  it('queues an email for each step of an order, and escapes what the customer typed', async () => {
    const c = await signUp();
    const p = await product();
    const place = () => order(c.auth, [{ productId: p.id, qty: 1 }], { customerName: '<b>Asha</b>' }).expect(201);
    const id = (await place()).body.data.orders[0].id;
    await setStatus(id, 'SHIPPED').expect(200);
    await request(app.server).patch(`/api/admin/orders/${id}/status`).set(admin).send({ awb: 'AWB1' }).expect(200);
    await setStatus(id, 'DELIVERED').expect(200);
    const second = (await place()).body.data.orders[0].id;
    await request(app.server).patch(`/api/orders/${second}/cancel`).set(c.auth).send({}).expect(200);

    const sent = async (refId: string) =>
      (await prisma.emailLog.findMany({ where: { refId }, orderBy: { createdAt: 'asc' } })).map((m) => m.template);
    expect(await sent(id)).toEqual(['order_confirmed', 'order_shipped', 'order_delivered']);
    expect(await sent(second)).toEqual(['order_confirmed', 'order_cancelled']);
    const mail = await prisma.emailLog.findFirstOrThrow({ where: { refId: id } });
    expect(mail.to).toBe('asha@dzone.test');
    expect(mail.html).not.toContain('<b>Asha');
  });

  it('keeps newsletter signups once per store, for admins to see', async () => {
    const join = (email: string, store = 'dream-moto') => request(app.server).post('/api/newsletter').send({ email, store });
    await join('Fan@dzone.test').expect(201);
    await join('fan@dzone.test').expect(201);
    await join('fan@dzone.test', 'd-zone').expect(201);
    await join('nope').expect(400);
    const list = await request(app.server).get('/api/admin/newsletter?store=dream-moto').set(admin).expect(200);
    expect(list.body.data.map((s: { email: string }) => s.email)).toEqual(['fan@dzone.test']);
  });

  it('sends security headers', async () => {
    const res = await request(app.server).get('/health').expect(200);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(res.headers['cross-origin-resource-policy']).toBe('cross-origin');
  });
});
