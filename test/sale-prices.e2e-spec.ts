import request from 'supertest';

import { prisma } from '../src/infrastructure/prisma';
import { type TestApp, buildTestApp, closeTestApp } from './helpers/build-app';
import { createCategoryViaApi, createProductViaApi } from './helpers/fixtures';
import { customerAuthHeader, setupAdminUser } from './helpers/test-users';

/** Flash sales and deals: the price shown everywhere is the price charged. */
describe('Sale prices (E2E)', () => {
  let app: TestApp;
  let token: string;
  let categoryId: string;

  beforeAll(async () => {
    app = await buildTestApp();
  });
  afterAll(async () => {
    await closeTestApp(app);
  });
  beforeEach(async () => {
    ({ accessToken: token } = await setupAdminUser(app));
    shopper = await customerAuthHeader(app);
    categoryId = (await createCategoryViaApi(app, token, { store: 'dream-moto' })).id;
  });

  const hours = (n: number) => new Date(Date.now() + n * 3_600_000).toISOString();
  const admin = () => ({ Authorization: `Bearer ${token}` });
  const product = (over: Parameters<typeof createProductViaApi>[3] = {}) =>
    createProductViaApi(app, token, categoryId, { price: 400, oldPrice: 500, stock: 20, ...over });
  const flash = async (productIds: string[], over: object = {}) =>
    (
      await request(app.server).post('/api/admin/flash-sales').set(admin())
        .send({ store: 'dream-moto', name: 'Flash', discountPercent: 25, productIds, startTime: hours(-1), endTime: hours(1), ...over })
        .expect(201)
    ).body.data;
  const deal = (productId: string, dealPrice: number, over: object = {}) =>
    request(app.server).post('/api/admin/deals').set(admin())
      .send({ store: 'dream-moto', productId, dealPrice, originalPrice: 400, endTime: hours(1), ...over })
      .expect(201);
  const get = async (url: string, headers = {}) =>
    (await request(app.server).get(url).set(headers).expect(200)).body.data;
  const shown = (id: string) => get(`/api/products/${id}?store=dream-moto`);

  type Item = { productId: string; qty: number; size?: string };
  let shopper: { Authorization: string };
  const order = (items: Item[], over: object = {}) =>
    request(app.server).post('/api/orders').set(shopper).send({
      customerName: 'Asha Menon', customerEmail: 'asha@dzone.test', customerPhone: '+919800000000',
      shippingAddress: { line1: '12 Marine Drive', city: 'Kochi', state: 'KL', postalCode: '682001', country: 'India' },
      paymentMethod: 'COD', originStore: 'dream-moto', items, ...over,
    });

  it('a flash sale price is the same in lists, home, wishlist, cart, quote and order', async () => {
    const p = await product();
    await flash([p.id]);

    const listed = (await get('/api/products?store=dream-moto')).items?.[0] ??
      (await get('/api/products?store=dream-moto'))[0];
    const detail = await shown(p.id);
    for (const x of [listed, detail]) {
      expect(x).toMatchObject({ price: 300, oldPrice: 500, discount: 40 });
      expect(x.saleEndsAt).toBeTruthy();
    }

    const home = await get('/api/home?store=dream-moto');
    expect(home.sales).toHaveLength(1);
    expect(home.sales[0]).toMatchObject({ name: 'Flash', discountPercent: 25 });
    expect(home.sales[0].products[0]).toMatchObject({ id: p.id, price: 300 });
    expect(home.deals[0].price).toBe(300);
    expect(home.newArrivals[0].price).toBe(300);
    expect(home.categoryRows[0].products[0].price).toBe(300);

    const customer = await customerAuthHeader(app);
    await request(app.server).post('/api/wishlist/sync').set(customer)
      .send({ productIds: [p.id], store: 'dream-moto' });
    expect((await get('/api/wishlist?store=dream-moto', customer))[0].price).toBe(300);

    const guest = { 'x-cart-id': 'guest-sale' };
    await request(app.server).post('/api/cart/items').set(guest)
      .send({ productId: p.id, qty: 2, store: 'dream-moto' });
    for (const url of ['/api/cart?store=dream-moto', '/api/cart']) {
      const cart = await get(url, guest);
      expect(cart).toMatchObject({ subtotal: 600 });
      expect(cart.items[0]).toMatchObject({ unitPrice: 300, lineTotal: 600 });
      expect(cart.items[0].product).toMatchObject({ price: 300, oldPrice: 500 });
    }

    const quote = await request(app.server).post('/api/shipping/quote')
      .send({ pincode: '682001', paymentMethod: 'COD', originStore: 'dream-moto', items: [{ productId: p.id, qty: 2 }] })
      .expect(200);
    expect(quote.body.data.stores[0].subtotal).toBe(600);

    const placed = await order([{ productId: p.id, qty: 2 }], { expectedSubtotal: 600 }).expect(201);
    expect(placed.body.data.orders[0].subtotal).toBe(600);
    const line = await prisma.orderItem.findFirstOrThrow({ where: { productId: p.id } });
    expect(Number(line.price)).toBe(300);
  });

  it('uses the lower of a deal and a sale, and never raises a price', async () => {
    const [both, dear] = [await product(), await product()];
    await flash([both.id]);
    await flash([both.id], { name: 'Bigger', discountPercent: 30 });
    await deal(both.id, 250);
    await deal(dear.id, 450);
    expect((await shown(both.id)).price).toBe(250);
    const unchanged = await shown(dear.id);
    expect(unchanged).toMatchObject({ price: 400, oldPrice: 500 });
    expect(unchanged.saleEndsAt).toBeUndefined();
    const home = await get('/api/home?store=dream-moto');
    const deals = home.sales.find((s: { id: string }) => s.id === 'deals');
    expect(deals).toMatchObject({ discountPercent: null });
    expect(deals.products.map((x: { id: string }) => x.id)).toEqual([both.id]);
  });

  it('packs with their own price get the same proportion off', async () => {
    const p = await product({ variants: [{ size: '1', stock: 9 }, { size: '4', price: 1200, stock: 9 }] });
    await deal(p.id, 300);
    const sizes = (await shown(p.id)).variants as Array<{ size: string; price: number | null }>;
    expect(sizes.find((v) => v.size === '1')?.price).toBeNull();
    expect(sizes.find((v) => v.size === '4')?.price).toBe(900);
    const r = await order([{ productId: p.id, qty: 1, size: '1' }, { productId: p.id, qty: 1, size: '4' }]).expect(201);
    expect(r.body.data.orders[0].subtotal).toBe(1200);
  });

  it('ignores sales that are over, not started, switched off or of another store', async () => {
    const p = await product();
    await flash([p.id], { startTime: hours(1), endTime: hours(2) });
    await flash([p.id], { isActive: false });
    const base = { productIds: [p.id], name: 'x', discountPercent: 90 };
    const at = (h: number) => new Date(hours(h));
    await prisma.flashSale.create({ data: { ...base, store: 'dream_moto', startTime: at(-2), endTime: at(-1) } });
    await prisma.flashSale.create({ data: { ...base, store: 'd_zone', startTime: at(-2), endTime: at(1) } });
    expect((await shown(p.id)).price).toBe(400);
    expect((await get('/api/home?store=dream-moto')).sales).toEqual([]);
    expect((await order([{ productId: p.id, qty: 1 }]).expect(201)).body.data.orders[0].subtotal).toBe(400);
  });

  it('the admin keeps seeing the normal price', async () => {
    const p = await product();
    await flash([p.id]);
    expect(await get(`/api/admin/products/${p.id}`, admin())).toMatchObject({ price: 400, oldPrice: 500 });
  });

  it('refuses an order that would cost more than shown, and takes a cheaper one', async () => {
    const p = await product();
    const sale = await flash([p.id]);
    await request(app.server).patch(`/api/admin/flash-sales/${sale.id}`).set(admin()).send({ isActive: false }).expect(200);
    const refused = await order([{ productId: p.id, qty: 1 }], { expectedSubtotal: 300 }).expect(409);
    expect(refused.body).toMatchObject({ code: 'PRICE_CHANGED', details: { subtotal: 400 } });
    expect(await prisma.order.count()).toBe(0);
    expect((await shown(p.id)).stock).toBe(20);
    await order([{ productId: p.id, qty: 1 }], { expectedSubtotal: 450 }).expect(201);
  });
});
