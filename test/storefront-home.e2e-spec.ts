import request from 'supertest';

import { pickPriceBands } from '../src/routes/storefront/home/service';
import { type TestApp, buildTestApp, closeTestApp } from './helpers/build-app';
import { createCategoryViaApi, createProductViaApi } from './helpers/fixtures';
import { setupAdminUser } from './helpers/test-users';

describe('Storefront Home API (E2E)', () => {
  let app: TestApp;

  beforeAll(async () => {
    app = await buildTestApp();
  });

  afterAll(async () => {
    await closeTestApp(app);
  });

  it('requires a valid store', async () => {
    await request(app.server).get('/api/home').expect(400);
    await request(app.server).get('/api/home?store=nowhere').expect(400);
  });

  it("returns one store's categories, deals, price bands and category rows", async () => {
    const { accessToken } = await setupAdminUser(app);

    const gadgets = await createCategoryViaApi(app, accessToken, {
      store: 'd-zone',
      name: 'Gadgets',
      slug: 'home-gadgets',
    });
    const empty = await createCategoryViaApi(app, accessToken, {
      store: 'd-zone',
      name: 'Empty Shelf',
      slug: 'home-empty',
    });
    const motoOnly = await createCategoryViaApi(app, accessToken, {
      store: 'dream-moto',
      name: 'Moto Only',
      slug: 'home-moto-only',
    });

    const bigSaving = await createProductViaApi(app, accessToken, gadgets.id, {
      store: 'd-zone',
      name: 'Half Price Lamp',
      price: 150,
      oldPrice: 300,
      isFeatured: false,
    });
    const smallSaving = await createProductViaApi(app, accessToken, gadgets.id, {
      store: 'd-zone',
      name: 'Slight Saving Fan',
      price: 900,
      oldPrice: 1000,
      isFeatured: true,
    });
    const fullPrice = await createProductViaApi(app, accessToken, gadgets.id, {
      store: 'd-zone',
      name: 'Full Price Clock',
      price: 450,
      oldPrice: null,
      isFeatured: false,
    });
    await createProductViaApi(app, accessToken, gadgets.id, {
      store: 'd-zone',
      name: 'Draft Gadget',
      price: 50,
      oldPrice: 500,
      status: 'Draft',
    });
    await createProductViaApi(app, accessToken, motoOnly.id, {
      store: 'dream-moto',
      name: 'Moto Glove',
      price: 60,
      oldPrice: 600,
    });

    const res = await request(app.server).get('/api/home?store=d-zone').expect(200);
    const home = res.body.data;
    expect(res.headers['cache-control']).toBe('public, max-age=60');
    expect(home.store).toBe('d-zone');

    // Only d-zone categories that have products.
    expect(home.categories.map((c: { id: string }) => c.id)).toEqual([gadgets.id]);
    expect(home.categories[0].productCount).toBe(3);
    expect(home.categories.some((c: { id: string }) => c.id === empty.id)).toBe(false);

    // Discounted only, biggest saving first; drafts and other stores left out.
    expect(home.deals.map((p: { id: string }) => p.id)).toEqual([bigSaving.id, smallSaving.id]);

    // Featured products only (the fixture's default is featured, so the others opt out).
    expect(home.topPicks.map((p: { id: string }) => p.id)).toEqual([smallSaving.id]);

    // No product is flagged new, so the newest stand in.
    expect(home.newArrivals).toHaveLength(3);

    // 150 / 450 / 900: bands that each add products.
    expect(home.priceBands).toEqual([
      { max: 199, productCount: 1 },
      { max: 499, productCount: 2 },
      { max: 999, productCount: 3 },
    ]);

    expect(home.categoryRows).toHaveLength(1);
    expect(home.categoryRows[0].category.slug).toBe('home-gadgets');
    expect(home.categoryRows[0].products.map((p: { id: string }) => p.id).sort()).toEqual(
      [bigSaving.id, smallSaving.id, fullPrice.id].sort(),
    );
  });

  it('picks at most four price bands that each add products', () => {
    const counts = new Map([
      [99, 2], [199, 2], [299, 5], [499, 6], [999, 6], [1499, 9],
      [1999, 12], [2999, 12], [4999, 12], [9999, 12],
    ]);
    expect(pickPriceBands(counts)).toEqual([
      { max: 99, productCount: 2 },
      { max: 299, productCount: 5 },
      { max: 499, productCount: 6 },
      { max: 1499, productCount: 9 },
    ]);
    expect(pickPriceBands(new Map())).toEqual([]);
  });
});
