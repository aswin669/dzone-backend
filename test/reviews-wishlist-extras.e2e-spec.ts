import request from 'supertest';

import { prisma } from '../src/infrastructure/prisma';
import { type TestApp, buildTestApp, closeTestApp } from './helpers/build-app';
import { createCategoryViaApi, createProductViaApi } from './helpers/fixtures';
import { setupAdminUser, customerAuthHeader } from './helpers/test-users';

describe('Reviews, Wishlist & Extras API (E2E)', () => {
  let app: TestApp;

  beforeAll(async () => {
    app = await buildTestApp();
  });

  afterAll(async () => {
    await closeTestApp(app);
  });

  it('should submit, moderate, feature, and delete product reviews while syncing product rating', async () => {
    const { accessToken: adminToken } = await setupAdminUser(app);
    const cat = await createCategoryViaApi(app, adminToken, {
      store: 'dream-moto',
    });
    const product = await createProductViaApi(app, adminToken, cat.id, {
      store: 'dream-moto',
    });

    const regRes = await request(app.server)
      .post('/api/auth/register')
      .send({
        email: 'reviewer@dzone.test',
        password: 'Password123!',
        name: 'Vikram Rider',
      })
      .expect(201);
    const customerToken = regRes.body.data.accessToken as string;

    await prisma.order.create({
      data: {
        orderNumber: 'DM-REVIEW-1', store: 'dream_moto', userId: regRes.body.data.user.id,
        customerName: 'Reviewer', customerEmail: 'r@dzone.test', customerPhone: '9800000000', shippingAddress: {},
        subtotal: 1, shippingFee: 0, total: 1, paymentMethod: 'COD', orderStatus: 'DELIVERED',
        items: { create: { productId: product.id, name: 'x', price: 1, qty: 1, image: 'x' } },
      },
    });

    const createRes = await request(app.server)
      .post(`/api/products/${product.id}/reviews`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        rating: 5,
        title: 'Quiet on highways',
        comment: 'Great aerodynamics and comfort.',
      })
      .expect(201);
    expect(createRes.body.data.status).toBe('PENDING');
    const reviewId = createRes.body.data.id as string;

    // Pending review is not visible publicly yet
    const pubBefore = await request(app.server)
      .get(`/api/products/${product.id}/reviews`)
      .expect(200);
    expect(pubBefore.body.data).toHaveLength(0);

    // Admin approves & features
    await request(app.server)
      .patch(`/api/admin/reviews/${reviewId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'APPROVED', isFeatured: true })
      .expect(200);

    const pubAfter = await request(app.server)
      .get(`/api/products/${product.id}/reviews`)
      .expect(200);
    expect(pubAfter.body.data).toHaveLength(1);

    const featuredRes = await request(app.server)
      .get('/api/reviews/featured?store=dream-moto&limit=6')
      .expect(200);
    expect(featuredRes.body.data).toHaveLength(1);

    // Product rating & ratingCount updated
    const prodAfterApprove = await request(app.server)
      .get(`/api/products/${product.id}`)
      .expect(200);
    expect(prodAfterApprove.body.data.rating).toBe(5);
    expect(prodAfterApprove.body.data.ratingCount).toBe(1);

    // Admin deletes review -> rating resets to 0
    await request(app.server)
      .delete(`/api/admin/reviews/${reviewId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const prodAfterDelete = await request(app.server)
      .get(`/api/products/${product.id}`)
      .expect(200);
    expect(prodAfterDelete.body.data.rating).toBe(0);
    expect(prodAfterDelete.body.data.ratingCount).toBe(0);
  });

  it('should manage wishlist toggle, sync, and remove', async () => {
    await request(app.server).get('/api/wishlist').expect(401);

    const { accessToken: adminToken } = await setupAdminUser(app);
    const cat = await createCategoryViaApi(app, adminToken, {
      store: 'dream-moto',
    });
    const p1 = await createProductViaApi(app, adminToken, cat.id, {
      store: 'dream-moto',
    });
    const p2 = await createProductViaApi(app, adminToken, cat.id, {
      store: 'dream-moto',
    });

    const regRes = await request(app.server)
      .post('/api/auth/register')
      .send({
        email: 'wish@dzone.test',
        password: 'Password123!',
        name: 'Wish User',
      })
      .expect(201);
    const token = regRes.body.data.accessToken as string;

    // Toggle add
    const toggleAdd = await request(app.server)
      .post('/api/wishlist/toggle')
      .set('Authorization', `Bearer ${token}`)
      .send({ productId: p1.id })
      .expect(201);
    expect(toggleAdd.body.data.wishlisted).toBe(true);

    // Sync guest items
    const syncRes = await request(app.server)
      .post('/api/wishlist/sync')
      .set('Authorization', `Bearer ${token}`)
      .send({ productIds: [p1.id, p2.id] })
      .expect(200);
    expect(syncRes.body.data.productIds).toHaveLength(2);

    const listRes = await request(app.server)
      .get('/api/wishlist?store=dream-moto')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(listRes.body.data).toHaveLength(2);

    // Toggle remove
    const toggleRemove = await request(app.server)
      .post('/api/wishlist/toggle')
      .set('Authorization', `Bearer ${token}`)
      .send({ productId: p1.id })
      .expect(200);
    expect(toggleRemove.body.data.wishlisted).toBe(false);

    await request(app.server)
      .delete(`/api/wishlist/${p2.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
  });

  it('should serve analytics overview, export orders CSV, and handle contact inquiries', async () => {
    const { accessToken: adminToken } = await setupAdminUser(app);
    const cat = await createCategoryViaApi(app, adminToken, {
      store: 'dream-moto',
    });
    const product = await createProductViaApi(app, adminToken, cat.id, {
      store: 'dream-moto',
      price: 1500,
      stock: 4,
    });

    await request(app.server)
      .post('/api/orders')
      .set(await customerAuthHeader(app))
      .send({
        customerName: 'Guest Buyer',
        customerEmail: 'guest@dzone.test',
        customerPhone: '+919876543210',
        shippingAddress: {
          line1: '123 Road',
          city: 'Pune',
          state: 'MH',
          postalCode: '411001',
          country: 'India',
        },
        // A confirmed sale: unpaid ONLINE orders don't count until paid.
        paymentMethod: 'COD',
        items: [{ productId: product.id, qty: 1 }],
      })
      .expect(201);

    const overviewRes = await request(app.server)
      .get('/api/admin/analytics/overview?store=dream-moto&days=30')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(overviewRes.body.data.ordersCount).toBe(1);
    expect(overviewRes.body.data.totalRevenue).toBe(1500);

    const csvRes = await request(app.server)
      .get('/api/admin/orders/export?store=dream-moto')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain('Order Number');
    expect(csvRes.text).toContain('Guest Buyer');

    // Contact inquiry
    const contactRes = await request(app.server)
      .post('/api/contact')
      .send({
        store: 'dream-moto',
        name: 'Aarav Sharma',
        email: 'aarav@dzone.test',
        subject: 'Bulk Order',
        message: 'Need 10 helmets.',
      })
      .expect(201);
    const contactId = contactRes.body.data.id as string;

    const listContacts = await request(app.server)
      .get('/api/admin/contacts?status=NEW')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(listContacts.body.data).toHaveLength(1);

    const patchContact = await request(app.server)
      .patch(`/api/admin/contacts/${contactId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'RESOLVED' })
      .expect(200);
    expect(patchContact.body.data.status).toBe('RESOLVED');
  });
});
