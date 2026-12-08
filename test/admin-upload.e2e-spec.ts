import request from 'supertest';

import { type TestApp, buildTestApp, closeTestApp } from './helpers/build-app';
import { setupAdminUser } from './helpers/test-users';

describe('Admin Upload API (E2E)', () => {
  let app: TestApp;

  beforeAll(async () => {
    app = await buildTestApp();
  });

  afterAll(async () => {
    await closeTestApp(app);
  });

  it('POST /api/admin/upload should return 401 without token', async () => {
    await request(app.server).post('/api/admin/upload').expect(401);
  });

  it('POST /api/admin/upload should upload a valid PNG and return URL', async () => {
    const { accessToken } = await setupAdminUser(app);
    const pngBuffer = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64',
    );

    const res = await request(app.server)
      .post('/api/admin/upload')
      .set('Authorization', `Bearer ${accessToken}`)
      .attach('file', pngBuffer, {
        filename: 'test-helmet.png',
        contentType: 'image/png',
      })
      .expect(201);

    expect(res.body.status).toBe('success');
    expect(res.body.data.url).toContain('/uploads/');
    expect(res.body.data.mimeType).toBe('image/png');
  });

  it('POST /api/admin/upload should reject unsupported file types with 400', async () => {
    const { accessToken } = await setupAdminUser(app);

    const res = await request(app.server)
      .post('/api/admin/upload')
      .set('Authorization', `Bearer ${accessToken}`)
      .attach('file', Buffer.from('hello'), {
        filename: 'script.txt',
        contentType: 'text/plain',
      })
      .expect(400);

    expect(res.body.status).toBe('error');
  });
});
