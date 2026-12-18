import request from 'supertest';

import { prisma } from '../src/infrastructure/prisma';
import { type TestApp, buildTestApp, closeTestApp } from './helpers/build-app';
import { createCategoryViaApi, createProductViaApi } from './helpers/fixtures';
import { customerAuthHeader, setupAdminUser } from './helpers/test-users';

/**
 * Phase 4: influencers, referral clicks, attribution at checkout (coupon
 * first, then link), the commission lifecycle (delivery lock, approval,
 * cancel/refund reversal) and payouts.
 */
describe('Affiliate core (E2E)', () => {
  let app: TestApp;
  let token: string;

  beforeAll(async () => {
    app = await buildTestApp();
  });

  afterAll(async () => {
    await closeTestApp(app);
  });

  beforeEach(async () => {
    ({ accessToken: token } = await setupAdminUser(app));
  });

  const auth = () => ({ Authorization: `Bearer ${token}` });
  const api = (path: string) => `/api/admin/affiliate${path}`;

  const orderBody = (items: Array<Record<string, unknown>>, extra: Record<string, unknown> = {}) => ({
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

  async function product(price: number, store: 'dream-moto' | 'd-zone' = 'dream-moto') {
    const cat = await createCategoryViaApi(app, token, { store });
    return createProductViaApi(app, token, cat.id, { store, price, stock: 50 });
  }

  async function influencer(body: Record<string, unknown> = {}) {
    const res = await request(app.server)
      .post(api('/influencers'))
      .set(auth())
      .send({ name: 'Aarav Mehta', email: 'Aarav@Creators.test', commissionRate: 10, ...body })
      .expect(201);
    return res.body.data as { id: string; referralCode: string; email: string; cookieDays: number };
  }

  async function click(code: string, visitorId = 'visitor-0001') {
    return request(app.server)
      .post('/api/affiliate/click')
      .send({ code, store: 'dream-moto', visitorId, landingPath: '/dream-moto-store' });
  }

  async function placeOrder(body: Record<string, unknown>) {
    // D-Zone orders need a signed-in customer.
    const signIn = JSON.stringify(body).includes('"d-zone"') ? await customerAuthHeader(app) : {};
    const res = await request(app.server).post('/api/orders').set(signIn).send(body).expect(201);
    return res.body.data as { orders: Array<{ id: string; total: number; subtotal: number; discount: number }> };
  }

  const commissionOf = (orderId: string) =>
    prisma.affiliateCommission.findUnique({ where: { orderId } });

  const setStatus = (id: string, body: Record<string, unknown>) =>
    request(app.server).patch(`/api/admin/orders/${id}/status`).set(auth()).send(body);

  async function deliverPaid(orderId: string) {
    await setStatus(orderId, { orderStatus: 'DELIVERED', paymentStatus: 'PAID' }).expect(200);
  }

  it('manages influencers: unique email and code, status changes pause and resume coupons', async () => {
    const inf = await influencer();
    expect(inf.referralCode).toBe('DZ-AARAVMEHTA');
    expect(inf.email).toBe('aarav@creators.test');

    await request(app.server)
      .post(api('/influencers'))
      .set(auth())
      .send({ name: 'Other', email: 'aarav@creators.test', commissionRate: 5 })
      .expect(409);
    await request(app.server)
      .post(api('/influencers'))
      .set(auth())
      .send({ name: 'Other', email: 'other@creators.test', commissionRate: 5, referralCode: 'dz-aaravmehta' })
      .expect(409);
    // Same name, generated code gets a suffix.
    const twin = await influencer({ email: 'twin@creators.test' });
    expect(twin.referralCode).toBe('DZ-AARAVMEHTA2');

    const edited = await request(app.server)
      .patch(api(`/influencers/${inf.id}`))
      .set(auth())
      .send({
        niche: 'Moto vlogs',
        socialProfiles: [{ platform: 'INSTAGRAM', url: 'https://instagram.com/aarav', followers: 52000 }],
      })
      .expect(200);
    expect(edited.body.data.socialProfiles).toHaveLength(1);

    const coupon = await request(app.server)
      .post(api('/coupons'))
      .set(auth())
      .send({ influencerId: inf.id, code: 'aarav10', type: 'PERCENTAGE', value: 10, expiryDate: '2099-12-31' })
      .expect(201);
    expect(coupon.body.data).toMatchObject({ code: 'AARAV10', isActive: true });

    await request(app.server)
      .post(api(`/influencers/${inf.id}/status`))
      .set(auth())
      .send({ status: 'SUSPENDED' })
      .expect(400); // reason required
    await request(app.server)
      .post(api(`/influencers/${inf.id}/status`))
      .set(auth())
      .send({ status: 'SUSPENDED', reason: 'Fake followers' })
      .expect(200);

    let c = await prisma.coupon.findUniqueOrThrow({ where: { code: 'AARAV10' } });
    expect(c).toMatchObject({ isActive: false, pausedByInfluencer: true });
    await request(app.server)
      .patch(api(`/coupons/${c.id}`))
      .set(auth())
      .send({ isActive: true })
      .expect(409);
    expect((await click(inf.referralCode)).status).toBe(204);

    await request(app.server)
      .post(api(`/influencers/${inf.id}/status`))
      .set(auth())
      .send({ status: 'ACTIVE' })
      .expect(200);
    c = await prisma.coupon.findUniqueOrThrow({ where: { code: 'AARAV10' } });
    expect(c).toMatchObject({ isActive: true, pausedByInfluencer: false });

    const list = await request(app.server).get(api('/influencers?search=aarav')).set(auth()).expect(200);
    expect(list.body.meta.total).toBe(2);
  });

  it('tracks clicks only for active codes and reuses a recent click for the same visitor', async () => {
    const inf = await influencer();
    expect((await click('NOPE')).status).toBe(204);

    const first = await click(inf.referralCode.toLowerCase());
    expect(first.status).toBe(200);
    expect(first.body.data).toMatchObject({ code: inf.referralCode, cookieDays: 30 });
    const again = await click(inf.referralCode);
    expect(again.body.data.clickId).toBe(first.body.data.clickId);
    const other = await click(inf.referralCode, 'visitor-0002');
    expect(other.body.data.clickId).not.toBe(first.body.data.clickId);

    const clicks = await request(app.server).get(api('/clicks')).set(auth()).expect(200);
    expect(clicks.body.meta.total).toBe(2);
    const row = await prisma.affiliateClick.findUniqueOrThrow({ where: { id: first.body.data.clickId } });
    expect(row.ipHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('credits referral-link orders on every storefront, but not self-referrals, stale or forged clicks', async () => {
    const inf = await influencer();
    const moto = await product(1000);
    const zone = await product(500, 'd-zone');
    const { clickId } = (await click(inf.referralCode)).body.data;
    const affiliate = { code: inf.referralCode, clickId };

    const placed = await placeOrder(
      orderBody(
        [
          { productId: moto.id, qty: 2, originStore: 'dream-moto' },
          { productId: zone.id, qty: 1, originStore: 'd-zone' },
        ],
        { affiliate },
      ),
    );
    expect(placed.orders).toHaveLength(2);
    for (const o of placed.orders) {
      const c = await commissionOf(o.id);
      expect(c).toMatchObject({ influencerId: inf.id, source: 'LINK', clickId, status: 'PENDING' });
      // Shipping is excluded: 10% of the subtotal.
      expect(Number(c!.amount)).toBeCloseTo(o.subtotal * 0.1, 2);
    }

    // Self-referral earns nothing.
    const self = await placeOrder(
      orderBody([{ productId: moto.id, qty: 1 }], { affiliate, customerEmail: 'AARAV@creators.test' }),
    );
    expect(await commissionOf(self.orders[0].id)).toBeNull();

    // A forged click id, or a code without a click, earns nothing.
    const forged = await placeOrder(
      orderBody([{ productId: moto.id, qty: 1 }], { affiliate: { code: inf.referralCode, clickId: 'cxxxxxxxxxxxxxxxxxxxxxxxx' } }),
    );
    expect(await commissionOf(forged.orders[0].id)).toBeNull();
    const noClick = await placeOrder(
      orderBody([{ productId: moto.id, qty: 1 }], { affiliate: { code: inf.referralCode } }),
    );
    expect(await commissionOf(noClick.orders[0].id)).toBeNull();

    // A click older than the cookie window has expired.
    await prisma.affiliateClick.update({
      where: { id: clickId },
      data: { createdAt: new Date(Date.now() - 31 * 86_400_000) },
    });
    const stale = await placeOrder(orderBody([{ productId: moto.id, qty: 1 }], { affiliate }));
    expect(await commissionOf(stale.orders[0].id)).toBeNull();
  });

  it("an influencer's coupon wins over another's link, and stops working while they are suspended", async () => {
    const linkOwner = await influencer();
    const couponOwner = await influencer({ name: 'Diya Rao', email: 'diya@creators.test', commissionRate: 15 });
    await request(app.server)
      .post(api('/coupons'))
      .set(auth())
      .send({ influencerId: couponOwner.id, code: 'DIYA15', type: 'FIXED', value: 100, expiryDate: '2099-12-31' })
      .expect(201);
    const moto = await product(1000);
    const { clickId } = (await click(linkOwner.referralCode)).body.data;

    const placed = await placeOrder(
      orderBody([{ productId: moto.id, qty: 1 }], {
        couponCode: 'DIYA15',
        affiliate: { code: linkOwner.referralCode, clickId },
      }),
    );
    const c = await commissionOf(placed.orders[0].id);
    expect(c).toMatchObject({ influencerId: couponOwner.id, source: 'COUPON', clickId: null });
    expect(Number(c!.baseAmount)).toBe(900);
    expect(Number(c!.amount)).toBe(135);

    await request(app.server)
      .post(api(`/influencers/${couponOwner.id}/status`))
      .set(auth())
      .send({ status: 'SUSPENDED', reason: 'Policy breach' })
      .expect(200);
    // Even if someone re-enables the coupon from the marketing screen.
    await prisma.coupon.update({ where: { code: 'DIYA15' }, data: { isActive: true } });
    const res = await request(app.server)
      .post('/api/orders')
      .send(orderBody([{ productId: moto.id, qty: 1 }], { couponCode: 'DIYA15' }))
      .expect(400);
    expect(res.body.message).toMatch(/no longer active/i);
  });

  it('locks commissions until the return window after delivery, then approves; cancel and refunds reverse or reduce', async () => {
    const inf = await influencer({ commissionRate: 10 });
    const moto = await product(1000);
    const { clickId } = (await click(inf.referralCode)).body.data;
    const affiliate = { code: inf.referralCode, clickId };

    const [a, b, d, e] = [
      await placeOrder(orderBody([{ productId: moto.id, qty: 1 }], { affiliate })),
      await placeOrder(orderBody([{ productId: moto.id, qty: 1 }], { affiliate })),
      await placeOrder(orderBody([{ productId: moto.id, qty: 1 }], { affiliate })),
      await placeOrder(orderBody([{ productId: moto.id, qty: 1 }], { affiliate })),
    ].map((p) => p.orders[0]);

    // a: delivered and paid -> lock set; approved only after the window.
    await deliverPaid(a.id);
    const locked = await commissionOf(a.id);
    expect(locked!.lockUntil).not.toBeNull();
    expect(await app.di.affiliateService.approveDue(new Date())).toBe(0);
    const later = new Date(locked!.lockUntil!.getTime() + 1000);
    expect(await app.di.affiliateService.approveDue(later)).toBe(1);
    expect((await commissionOf(a.id))!.status).toBe('APPROVED');

    // b: cancelled -> reversed.
    await setStatus(b.id, { orderStatus: 'CANCELLED', cancelReason: 'Changed mind' }).expect(200);
    expect(await commissionOf(b.id)).toMatchObject({ status: 'REVERSED' });

    // d: paid, then half refunded -> commission halved; then the rest -> reversed.
    await setStatus(d.id, { paymentStatus: 'PAID' }).expect(200);
    const refund = async (amount: number) => {
      const r = await request(app.server)
        .post(`/api/admin/orders/${d.id}/refunds`)
        .set(auth())
        .send({ amount, reason: 'Damaged item' })
        .expect(201);
      await request(app.server)
        .post(`/api/admin/orders/${d.id}/refunds/${r.body.data.id}/process`)
        .set(auth())
        .send({ method: 'MANUAL', reference: 'UPI-1' })
        .expect(200);
    };
    const full = (await commissionOf(d.id))!;
    await refund(Number((d.total / 2).toFixed(2)));
    const half = (await commissionOf(d.id))!;
    expect(half.status).toBe('PENDING');
    expect(Number(half.amount)).toBeCloseTo(Number(full.amount) / 2, 1);
    await refund(Number((d.total - Number((d.total / 2).toFixed(2))).toFixed(2)));
    expect(await commissionOf(d.id)).toMatchObject({ status: 'REVERSED' });

    // e: manual approval needs a paid order.
    const eCommission = (await commissionOf(e.id))!;
    await request(app.server).post(api(`/commissions/${eCommission.id}/approve`)).set(auth()).expect(409);
    await setStatus(e.id, { paymentStatus: 'PAID' }).expect(200);
    await request(app.server).post(api(`/commissions/${eCommission.id}/approve`)).set(auth()).expect(200);

    // The order screen shows who referred it.
    const detail = await request(app.server).get(`/api/admin/orders/${a.id}`).set(auth()).expect(200);
    expect(detail.body.data.affiliate).toMatchObject({
      influencerId: inf.id,
      referralCode: inf.referralCode,
      source: 'LINK',
      status: 'APPROVED',
    });
  });

  it('pays approved commissions only, and a payout can be settled or cancelled', async () => {
    const inf = await influencer({ commissionRate: 10 });
    const moto = await product(1000);
    const { clickId } = (await click(inf.referralCode)).body.data;
    const affiliate = { code: inf.referralCode, clickId };
    const orders = [];
    for (let i = 0; i < 3; i += 1) {
      orders.push((await placeOrder(orderBody([{ productId: moto.id, qty: 1 }], { affiliate }))).orders[0]);
    }
    const ids: string[] = [];
    for (const o of orders) ids.push((await commissionOf(o.id))!.id);

    // Not approved yet.
    await request(app.server)
      .post(api('/payouts'))
      .set(auth())
      .send({ influencerId: inf.id, commissionIds: [ids[0]], method: 'UPI' })
      .expect(409);

    for (const o of orders) await deliverPaid(o.id);
    for (const id of ids) {
      await request(app.server).post(api(`/commissions/${id}/approve`)).set(auth()).expect(200);
    }

    // Paid payouts need a transfer reference.
    await request(app.server)
      .post(api('/payouts'))
      .set(auth())
      .send({ influencerId: inf.id, commissionIds: [ids[0]], method: 'UPI', markPaid: true })
      .expect(400);

    const pending = await request(app.server)
      .post(api('/payouts'))
      .set(auth())
      .send({ influencerId: inf.id, commissionIds: [ids[0], ids[1]], method: 'BANK_TRANSFER' })
      .expect(201);
    expect(pending.body.data).toMatchObject({ status: 'PENDING', amount: 200 });
    expect(pending.body.data.reference).toMatch(/^PAY-\d{6}$/);

    // A commission can only be in one payout.
    await request(app.server)
      .post(api('/payouts'))
      .set(auth())
      .send({ influencerId: inf.id, commissionIds: [ids[1]], method: 'UPI' })
      .expect(409);

    // Cancel releases them; then pay all three at once.
    await request(app.server).post(api(`/payouts/${pending.body.data.id}/cancel`)).set(auth()).expect(200);
    const payout = await request(app.server)
      .post(api('/payouts'))
      .set(auth())
      .send({ influencerId: inf.id, commissionIds: ids, method: 'UPI' })
      .expect(201);
    await request(app.server)
      .post(api(`/payouts/${payout.body.data.id}/mark-paid`))
      .set(auth())
      .send({ transactionRef: 'UTR123456' })
      .expect(200);

    const paid = await prisma.affiliateCommission.findMany({ where: { id: { in: ids } } });
    expect(paid.every((c) => c.status === 'PAID' && c.payoutId === payout.body.data.id)).toBe(true);
    await request(app.server).post(api(`/commissions/${ids[0]}/reverse`)).set(auth()).send({ reason: 'Late return' }).expect(409);

    const overview = await request(app.server).get(api('/overview')).set(auth()).expect(200);
    expect(overview.body.data).toMatchObject({ clicks: 1, orders: 3 });
    expect(overview.body.data.commissions.PAID).toBe(300);
    expect(overview.body.data.topInfluencers[0]).toMatchObject({ influencerId: inf.id, orders: 3 });
  });

  it('reversing a commission inside a pending payout takes it out of the payout', async () => {
    const inf = await influencer({ commissionRate: 10 });
    const moto = await product(1000);
    const { clickId } = (await click(inf.referralCode)).body.data;
    const affiliate = { code: inf.referralCode, clickId };
    const o1 = (await placeOrder(orderBody([{ productId: moto.id, qty: 1 }], { affiliate }))).orders[0];
    const o2 = (await placeOrder(orderBody([{ productId: moto.id, qty: 1 }], { affiliate }))).orders[0];
    const c1 = (await commissionOf(o1.id))!.id;
    const c2 = (await commissionOf(o2.id))!.id;
    for (const o of [o1, o2]) await deliverPaid(o.id);
    for (const c of [c1, c2]) await request(app.server).post(api(`/commissions/${c}/approve`)).set(auth()).expect(200);

    const payout = await request(app.server)
      .post(api('/payouts'))
      .set(auth())
      .send({ influencerId: inf.id, commissionIds: [c1, c2], method: 'UPI' })
      .expect(201);
    await request(app.server).post(api(`/commissions/${c1}/reverse`)).set(auth()).send({ reason: 'Returned' }).expect(200);

    let p = await prisma.affiliatePayout.findUniqueOrThrow({ where: { id: payout.body.data.id } });
    expect(Number(p.amount)).toBe(100);
    expect(p.status).toBe('PENDING');
    await request(app.server).post(api(`/commissions/${c2}/reverse`)).set(auth()).send({ reason: 'Returned' }).expect(200);
    p = await prisma.affiliatePayout.findUniqueOrThrow({ where: { id: payout.body.data.id } });
    expect(p.status).toBe('CANCELLED');
  });

  it('is limited to admins with every storefront and the influencer permissions', async () => {
    const makeAdmin = async (email: string, permissions: string[], allowedStores: string[] = []) => {
      const role = await request(app.server)
        .post('/api/admin/roles')
        .set(auth())
        .send({ name: `Role ${email}`, permissions })
        .expect(201);
      await request(app.server)
        .post('/api/admin/users')
        .set(auth())
        .send({ name: 'Ops', email, password: 'Operator123!', roleId: role.body.data.id, allowedStores })
        .expect(201);
      const login = await request(app.server)
        .post('/api/admin/auth/login')
        .send({ email, password: 'Operator123!' })
        .expect(200);
      return { Authorization: `Bearer ${login.body.data.accessToken}` };
    };

    const scoped = await makeAdmin('scoped@dzone.test', ['influencers'], ['dream-moto']);
    await request(app.server).get(api('/influencers')).set(scoped).expect(403);

    const reader = await makeAdmin('reader@dzone.test', ['influencers.read']);
    await request(app.server).get(api('/influencers')).set(reader).expect(200);
    await request(app.server)
      .post(api('/influencers'))
      .set(reader)
      .send({ name: 'X Y', email: 'xy@creators.test', commissionRate: 5 })
      .expect(403);

    const manager = await makeAdmin('manager@dzone.test', ['influencers.read', 'influencers.write']);
    await request(app.server)
      .post(api('/payouts'))
      .set(manager)
      .send({ influencerId: 'x', commissionIds: ['y'], method: 'UPI' })
      .expect(403);

    const legacy = await makeAdmin('legacy@dzone.test', ['influencers']);
    await request(app.server)
      .post(api('/payouts'))
      .set(legacy)
      .send({ influencerId: 'missing', commissionIds: ['y'], method: 'UPI' })
      .expect(404);
  });
});
