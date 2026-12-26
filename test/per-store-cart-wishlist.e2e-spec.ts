import request from 'supertest';

import { prisma } from '../src/infrastructure/prisma';
import { type TestApp, buildTestApp, closeTestApp } from './helpers/build-app';
import { createCategoryViaApi, createProductViaApi } from './helpers/fixtures';
import { setupAdminUser } from './helpers/test-users';

/** Each storefront has its own cart and wishlist, even for a shared product. */
describe('Per-storefront cart and wishlist (E2E)', () => {
  let app: TestApp;

  beforeAll(async () => {
    app = await buildTestApp();
  });

  afterAll(async () => {
    await closeTestApp(app);
  });

  /** A product sold on both D-Zone and Dream Moto, and a signed-in customer. */
  async function setup() {
    const { accessToken: adminToken } = await setupAdminUser(app);
    const cat = await createCategoryViaApi(app, adminToken, { store: 'dream-moto' });
    const product = await createProductViaApi(app, adminToken, cat.id, {
      store: 'dream-moto',
      price: 100,
      stock: 10,
    });
    await prisma.product.update({
      where: { id: product.id },
      data: { stores: ['d_zone', 'dream_moto'] },
    });
    await prisma.category.update({
      where: { id: cat.id },
      data: { stores: ['d_zone', 'dream_moto'] },
    });
    const placement = await prisma.productPlacement.findFirst({
      where: { productId: product.id },
    });
    if (placement) {
      const { id: _id, ...rest } = placement;
      await prisma.productPlacement.create({
        data: { ...rest, store: 'd_zone' },
      });
    }
    const reg = await request(app.server)
      .post('/api/auth/register')
      .send({ email: 'perstore@dzone.test', password: 'Password123!', name: 'Per Store' })
      .expect(201);
    const auth = { Authorization: `Bearer ${reg.body.data.accessToken as string}` };
    return { product, auth };
  }

  const cartQty = async (headers: Record<string, string>, store: string) => {
    const res = await request(app.server).get(`/api/cart?store=${store}`).set(headers).expect(200);
    return res.body.data.itemCount as number;
  };

  it('keeps a shared product as separate cart lines, through sign-in, clear and checkout', async () => {
    const { product, auth } = await setup();
    const guest = { 'x-cart-id': 'guest-per-store' };
    const add = (store: string, qty: number, headers: Record<string, string>) =>
      request(app.server).post('/api/cart/items').set(headers).send({ productId: product.id, qty, store }).expect(201);

    await add('d-zone', 1, guest);
    const moto = await add('dream-moto', 2, guest);
    expect(moto.body.data.items).toHaveLength(1);
    expect(moto.body.data.subtotal).toBe(200);
    expect(await cartQty(guest, 'd-zone')).toBe(1);

    const merged = await request(app.server)
      .post('/api/cart/merge?store=d-zone')
      .set({ ...auth, ...guest })
      .send({})
      .expect(200);
    expect(merged.body.data.itemCount).toBe(1);
    expect(await cartQty(auth, 'dream-moto')).toBe(2);

    await request(app.server).delete('/api/cart?store=d-zone').set(auth).expect(200);
    expect(await cartQty(auth, 'd-zone')).toBe(0);
    expect(await cartQty(auth, 'dream-moto')).toBe(2);

    await add('d-zone', 1, auth);
    await request(app.server)
      .post('/api/orders')
      .set(auth)
      .send({
        originStore: 'dream-moto',
        customerName: 'Per Store',
        customerEmail: 'perstore@dzone.test',
        customerPhone: '+919876543210',
        shippingAddress: { line1: '1 Road', city: 'Pune', state: 'MH', postalCode: '411001', country: 'India' },
        paymentMethod: 'ONLINE',
        items: [{ productId: product.id, qty: 2, originStore: 'dream-moto' }],
      })
      .expect(201);
    expect(await cartQty(auth, 'dream-moto')).toBe(0);
    expect(await cartQty(auth, 'd-zone')).toBe(1);
  });

  it('keeps separate wishlists, and treats calls with no storefront as all of them', async () => {
    const { product, auth } = await setup();
    const list = async (store?: string) => {
      const res = await request(app.server).get(`/api/wishlist${store ? `?store=${store}` : ''}`).set(auth).expect(200);
      return (res.body.data as unknown[]).length;
    };
    const toggle = (status: number, store?: string) =>
      request(app.server).post('/api/wishlist/toggle').set(auth).send({ productId: product.id, store }).expect(status);

    await toggle(201, 'd-zone');
    expect([await list('d-zone'), await list('dream-moto')]).toEqual([1, 0]);
    await toggle(400, 'dream-decore');

    const sync = await request(app.server)
      .post('/api/wishlist/sync')
      .set(auth)
      .send({ productIds: [product.id], store: 'dream-moto' })
      .expect(200);
    expect(sync.body.data.productIds).toEqual([product.id]);
    expect(await list()).toBe(1);

    await toggle(200, 'd-zone');
    expect([await list('d-zone'), await list('dream-moto')]).toEqual([0, 1]);

    await toggle(200);
    await toggle(201);
    expect([await list('d-zone'), await list('dream-moto')]).toEqual([1, 1]);
    await request(app.server).delete(`/api/wishlist/${product.id}?store=d-zone`).set(auth).expect(200);
    expect([await list('d-zone'), await list('dream-moto')]).toEqual([0, 1]);
  });
});
