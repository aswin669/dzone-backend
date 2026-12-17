import request from 'supertest';

import { prisma } from '../src/infrastructure/prisma';
import { type TestApp, buildTestApp, closeTestApp } from './helpers/build-app';
import { setupAdminUser } from './helpers/test-users';

/**
 * Phase 5: the public partner application (uploads, submit, duplicate rules,
 * status lookup, info-request reply) and the admin review workflow (start
 * review, request info, approve into an influencer, reject), with the email
 * outbox and permissions.
 */
describe('Influencer applications (E2E)', () => {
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
  const admin = (path = '') => `/api/admin/influencer-applications${path}`;

  const PNG = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.alloc(64, 1),
  ]);
  const PDF = Buffer.from('%PDF-1.4\n%test media kit\n');

  const form = (over: Record<string, unknown> = {}) => ({
    fullName: 'Riya Kapoor',
    email: 'Riya@Creators.test',
    phone: '+91 98000 11111',
    country: 'India',
    city: 'Mumbai',
    socialProfiles: [
      { platform: 'INSTAGRAM', url: 'https://www.instagram.com/riya.rides/', followers: 48000, engagementRate: 3.4 },
      { platform: 'YOUTUBE', url: 'https://youtube.com/@riyarides', followers: 12000 },
    ],
    contentCategories: ['Motorcycles', 'Travel'],
    audienceCountry: 'India',
    audienceAgeGroup: '18-24',
    introduction: 'I ride and review touring motorcycles across India every week.',
    whyCollaborate: 'My audience buys riding gear and asks me where to get it.',
    preferredCollabTypes: ['Reviews', 'Reels'],
    preferredContact: 'EMAIL',
    acceptTerms: true,
    acceptPrivacy: true,
    termsVersion: '2026-12',
    ...over,
  });

  const submit = (body: Record<string, unknown>) =>
    request(app.server).post('/api/affiliate/applications').send(body);

  async function apply(over: Record<string, unknown> = {}) {
    const res = await submit(form(over)).expect(201);
    const number = res.body.data.applicationNumber as string;
    const row = await prisma.influencerApplication.findUniqueOrThrow({ where: { applicationNumber: number } });
    return { id: row.id, number };
  }

  function upload(kind: 'PHOTO' | 'MEDIA_KIT', buf: Buffer, name: string) {
    return request(app.server).post(`/api/affiliate/uploads?kind=${kind}`).attach('file', buf, name);
  }

  /** Mail is dispatched after commit without awaiting; wait for it to settle. */
  async function mails(template: string, settled = true) {
    for (let i = 0; i < 40; i += 1) {
      const rows = await prisma.emailLog.findMany({ where: { template }, orderBy: { createdAt: 'asc' } });
      if (rows.length > 0 && (!settled || rows.every((r) => r.status !== 'QUEUED'))) return rows;
      await new Promise((r) => setTimeout(r, 50));
    }
    return prisma.emailLog.findMany({ where: { template } });
  }

  it('publishes programme terms and validates uploads by their content', async () => {
    const program = await request(app.server).get('/api/affiliate/program').expect(200);
    expect(program.body.data).toMatchObject({ commissionRate: 10, cookieDays: 30, termsVersion: '2026-12', captchaRequired: false });

    const photo = await upload('PHOTO', PNG, 'me.png').expect(201);
    expect(photo.body.data.uploadId).toEqual(expect.any(String));
    // A PDF is not a photo, whatever it is called.
    await upload('PHOTO', PDF, 'me.png').expect(400);
    await upload('MEDIA_KIT', PNG, 'kit.pdf').expect(400);
    const kit = await upload('MEDIA_KIT', PDF, 'kit.pdf').expect(201);

    const { id } = await apply({
      profilePhotoUploadId: photo.body.data.uploadId,
      mediaKitUploadId: kit.body.data.uploadId,
    });
    const row = await prisma.influencerApplication.findUniqueOrThrow({ where: { id } });
    expect(row.profilePhotoUrl).toMatch(/applications/);
    expect(row.mediaKitUrl).toMatch(/\.pdf$/);

    // An upload is used once; the wrong kind is refused.
    await submit(form({ email: 'b@creators.test', phone: '+91 90000 22222', socialProfiles: [{ platform: 'TIKTOK', url: 'https://tiktok.com/@b', followers: 1 }], profilePhotoUploadId: photo.body.data.uploadId })).expect(400);
  });

  it('submits an application, emails a receipt and lets the applicant check status', async () => {
    const res = await submit(form()).expect(201);
    expect(res.body.data).toMatchObject({ status: 'PENDING', applicationNumber: expect.stringMatching(/^INF-\d{4}-\d{6}$/) });
    const number = res.body.data.applicationNumber as string;

    const row = await prisma.influencerApplication.findUniqueOrThrow({
      where: { applicationNumber: number },
      include: { socialProfiles: true, events: true },
    });
    expect(row.emailNormalized).toBe('riya@creators.test');
    expect(row.phoneNormalized).toBe('919800011111');
    expect(row.totalFollowers).toBe(60000);
    expect(row.socialProfiles.map((p) => p.urlNormalized).sort()).toEqual(['instagram.com/riya.rides', 'youtube.com/@riyarides']);
    expect(row.events).toEqual([expect.objectContaining({ toStatus: 'PENDING', actor: 'APPLICANT' })]);
    expect(row.ipHash).toMatch(/^[a-f0-9]{64}$/);

    // SMTP is not configured under test, so the outbox records and skips.
    const [receipt] = await mails('application_submitted');
    expect(receipt).toMatchObject({ to: 'Riya@Creators.test', status: 'SKIPPED', refId: row.id });
    expect(receipt.text).toContain(number);

    const notification = await prisma.adminNotification.findFirst({ where: { title: { contains: number } } });
    expect(notification).not.toBeNull();

    const status = await request(app.server)
      .post('/api/affiliate/applications/status')
      .send({ applicationNumber: number, email: 'riya@creators.test' })
      .expect(200);
    expect(status.body.data).toMatchObject({ status: 'PENDING', applicationNumber: number });
    expect(status.body.data.email).toBeUndefined();

    // Wrong email and unknown number look the same.
    const wrong = await request(app.server)
      .post('/api/affiliate/applications/status')
      .send({ applicationNumber: number, email: 'someone@else.test' })
      .expect(404);
    const unknown = await request(app.server)
      .post('/api/affiliate/applications/status')
      .send({ applicationNumber: 'INF-2026-999999', email: 'riya@creators.test' })
      .expect(404);
    expect(wrong.body.message).toBe(unknown.body.message);
  });

  it('rejects invalid forms and duplicates, and survives a concurrent double submit', async () => {
    await submit(form({ acceptTerms: false })).expect(400);
    await submit(form({ socialProfiles: [] })).expect(400);
    await submit(form({ termsVersion: '2020-01' })).expect(409);
    await submit(form({ socialProfiles: [{ platform: 'INSTAGRAM', url: 'https://youtube.com/@x', followers: 1 }] })).expect(400);
    await submit(
      form({
        socialProfiles: [
          { platform: 'INSTAGRAM', url: 'https://instagram.com/riya', followers: 1 },
          { platform: 'INSTAGRAM', url: 'https://www.instagram.com/Riya/', followers: 1 },
        ],
      }),
    ).expect(400);

    // Two at once with the same email: one wins, the other gets 409.
    const results = await Promise.all([submit(form()), submit(form())]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);

    // Open application blocks the same email, phone or social URL.
    await submit(form({ email: 'RIYA@creators.test' })).expect(409);
    await submit(form({ email: 'new@creators.test' })).expect(409); // same phone
    await submit(
      form({
        email: 'new@creators.test',
        phone: '+91 90000 33333',
        socialProfiles: [{ platform: 'INSTAGRAM', url: 'http://instagram.com/riya.rides', followers: 5 }],
      }),
    ).expect(409);
    // Different person entirely is fine.
    await submit(
      form({
        fullName: 'Kabir Shah',
        email: 'kabir@creators.test',
        phone: '+91 90000 44444',
        socialProfiles: [{ platform: 'YOUTUBE', url: 'https://youtube.com/@kabir', followers: 900 }],
      }),
    ).expect(201);
  });

  it('runs review, info request with a one-time reply link, and rejection with a reapply window', async () => {
    const { id, number } = await apply();

    const reviewing = await request(app.server).post(admin(`/${id}/start-review`)).set(auth()).expect(200);
    expect(reviewing.body.data.status).toBe('UNDER_REVIEW');
    await request(app.server).post(admin(`/${id}/start-review`)).set(auth()).expect(409);
    expect(await mails('application_under_review')).toHaveLength(1);

    await request(app.server).post(admin(`/${id}/request-info`)).set(auth()).send({ message: 'short' }).expect(400);
    const asked = await request(app.server)
      .post(admin(`/${id}/request-info`))
      .set(auth())
      .send({ message: 'Please share your last three brand collaborations.' })
      .expect(200);
    expect(asked.body.data.status).toBe('INFO_REQUESTED');

    const [infoMail] = await mails('application_info_requested');
    const replyToken = /token=([A-Za-z0-9_-]+)/.exec(infoMail.text)?.[1];
    expect(replyToken).toBeDefined();
    const stored = await prisma.influencerApplication.findUniqueOrThrow({ where: { id } });
    expect(stored.infoResponseTokenHash).not.toBe(replyToken); // only the hash is kept

    const status = await request(app.server)
      .post('/api/affiliate/applications/status')
      .send({ applicationNumber: number, email: 'riya@creators.test' })
      .expect(200);
    expect(status.body.data.infoRequestNote).toBe('Please share your last three brand collaborations.');

    const view = await request(app.server).get(`/api/affiliate/applications/respond?token=${replyToken}`).expect(200);
    expect(view.body.data).toMatchObject({ applicationNumber: number, firstName: 'Riya' });
    await request(app.server).get(`/api/affiliate/applications/respond?token=${'x'.repeat(43)}`).expect(404);

    const kit = await upload('MEDIA_KIT', PDF, 'kit.pdf').expect(201);
    const replied = await request(app.server)
      .post('/api/affiliate/applications/respond')
      .send({ token: replyToken, response: 'Worked with two helmet brands in 2026.', mediaKitUploadId: kit.body.data.uploadId })
      .expect(200);
    expect(replied.body.data.status).toBe('UNDER_REVIEW');
    // The link works once.
    await request(app.server)
      .post('/api/affiliate/applications/respond')
      .send({ token: replyToken, response: 'Second try should fail.' })
      .expect(404);

    const note = await request(app.server).post(admin(`/${id}/notes`)).set(auth()).send({ body: 'Good fit for Dream Moto.' }).expect(201);
    expect(note.body.data.notes).toEqual([expect.objectContaining({ body: 'Good fit for Dream Moto.', adminName: 'Test Super Admin' })]);
    expect(note.body.data.infoResponse).toBe('Worked with two helmet brands in 2026.');
    expect(note.body.data.mediaKitUrl).toMatch(/\.pdf$/);

    const rejected = await request(app.server)
      .post(admin(`/${id}/reject`))
      .set(auth())
      .send({ reason: 'Audience is mostly outside our delivery area.' })
      .expect(200);
    expect(rejected.body.data).toMatchObject({ status: 'REJECTED', rejectionReason: 'Audience is mostly outside our delivery area.', reviewedByName: 'Test Super Admin' });
    expect(rejected.body.data.events.map((e: { toStatus: string }) => e.toStatus)).toEqual([
      'PENDING',
      'UNDER_REVIEW',
      'INFO_REQUESTED',
      'UNDER_REVIEW',
      'REJECTED',
    ]);
    await request(app.server).post(admin(`/${id}/approve`)).set(auth()).send({}).expect(409);
    expect(await mails('application_rejected')).toHaveLength(1);

    // Within the reapply window the same email is refused...
    const again = await submit(form()).expect(409);
    expect(again.body.message).toMatch(/apply again from/);
    // ...and allowed once the window is set to zero.
    await request(app.server)
      .put(admin('/program'))
      .set(auth())
      .send({ duplicateCheck: { reapplyAfterRejectionDays: 0 } })
      .expect(200);
    const second = await apply();
    const detail = await request(app.server).get(admin(`/${second.id}`)).set(auth()).expect(200);
    expect(detail.body.data.related).toEqual([expect.objectContaining({ id, status: 'REJECTED' })]);
  });

  it('approves into an influencer with a referral code and coupon, then blocks reapplying', async () => {
    const { id } = await apply();

    const approved = await request(app.server)
      .post(admin(`/${id}/approve`))
      .set(auth())
      .send({
        commissionRate: 12.5,
        cookieDays: 45,
        coupon: { code: 'riya15', type: 'PERCENTAGE', value: 15, expiryDate: '2099-12-31' },
      })
      .expect(200);
    expect(approved.body.data.status).toBe('APPROVED');
    expect(approved.body.data.influencer).toMatchObject({ referralCode: 'DZ-RIYAKAPOOR', status: 'ACTIVE' });

    const inf = await prisma.influencer.findUniqueOrThrow({
      where: { id: approved.body.data.influencer.id },
      include: { socialProfiles: true, coupons: true },
    });
    expect(inf).toMatchObject({ email: 'riya@creators.test', applicationId: id, city: 'Mumbai' });
    expect(Number(inf.commissionRate)).toBe(12.5);
    expect(inf.cookieDays).toBe(45);
    expect(inf.socialProfiles).toHaveLength(2);
    expect(inf.coupons).toEqual([expect.objectContaining({ code: 'RIYA15', isActive: true })]);

    const [mail] = await mails('application_approved');
    expect(mail.text).toContain('DZ-RIYAKAPOOR');
    expect(mail.text).toContain('RIYA15');
    expect(mail.text).toContain('?ref=DZ-RIYAKAPOOR');

    // The new partner shows up in the Phase 4 influencer list.
    const list = await request(app.server).get('/api/admin/affiliate/influencers').set(auth()).expect(200);
    expect(list.body.data.map((i: { email: string }) => i.email)).toContain('riya@creators.test');

    // An active partner cannot apply again.
    const again = await submit(form({ phone: '+91 90000 55555', socialProfiles: [{ platform: 'TIKTOK', url: 'https://tiktok.com/@riya', followers: 1 }] })).expect(409);
    expect(again.body.message).toMatch(/active partner/);

    // A taken referral code on approval is a 409, and the application stays open.
    const other = await apply({
      fullName: 'Kabir Shah',
      email: 'kabir@creators.test',
      phone: '+91 90000 44444',
      socialProfiles: [{ platform: 'YOUTUBE', url: 'https://youtube.com/@kabir', followers: 900 }],
    });
    await request(app.server).post(admin(`/${other.id}/approve`)).set(auth()).send({ referralCode: 'dz-riyakapoor' }).expect(409);
    const still = await prisma.influencerApplication.findUniqueOrThrow({ where: { id: other.id } });
    expect(still.status).toBe('PENDING');
  });

  it('lists with filters and counts, and emails a partner on suspension', async () => {
    const a = await apply();
    await apply({
      fullName: 'Kabir Shah',
      email: 'kabir@creators.test',
      phone: '+91 90000 44444',
      socialProfiles: [{ platform: 'YOUTUBE', url: 'https://youtube.com/@kabir', followers: 900 }],
      contentCategories: ['Gaming'],
    });
    await request(app.server).post(admin(`/${a.id}/start-review`)).set(auth()).expect(200);

    const all = await request(app.server).get(admin()).set(auth()).expect(200);
    expect(all.body.meta.total).toBe(2);
    expect(all.body.counts).toMatchObject({ PENDING: 1, UNDER_REVIEW: 1, APPROVED: 0 });

    const pending = await request(app.server).get(admin('?status=PENDING')).set(auth()).expect(200);
    expect(pending.body.data.map((x: { fullName: string }) => x.fullName)).toEqual(['Kabir Shah']);
    const yt = await request(app.server).get(admin('?platform=INSTAGRAM')).set(auth()).expect(200);
    expect(yt.body.data).toHaveLength(1);
    const cat = await request(app.server).get(admin('?category=Gaming')).set(auth()).expect(200);
    expect(cat.body.data).toHaveLength(1);
    const search = await request(app.server).get(admin('?search=riya')).set(auth()).expect(200);
    expect(search.body.data).toEqual([expect.objectContaining({ primaryPlatform: 'INSTAGRAM', totalFollowers: 60000 })]);

    const approved = await request(app.server).post(admin(`/${a.id}/approve`)).set(auth()).send({}).expect(200);
    const infId = approved.body.data.influencer.id as string;
    await request(app.server)
      .post(`/api/admin/affiliate/influencers/${infId}/status`)
      .set(auth())
      .send({ status: 'SUSPENDED', reason: 'Posted misleading claims about a product.' })
      .expect(200);
    const [suspended] = await mails('influencer_suspended');
    expect(suspended).toMatchObject({ to: 'riya@creators.test', status: 'SKIPPED' });
  });

  it('rate limits applications and enforces review and decide permissions', async () => {
    for (let i = 0; i < 5; i += 1) {
      await request(app.server).post('/api/affiliate/applications').set('x-test-rate-limit', 'on').send({}).expect(400);
    }
    await request(app.server).post('/api/affiliate/applications').set('x-test-rate-limit', 'on').send({}).expect(429);

    const { id } = await apply();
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
    await request(app.server).get(admin()).set(scoped).expect(403);

    const reader = await makeAdmin('reader@dzone.test', ['influencers.read']);
    await request(app.server).get(admin()).set(reader).expect(403);
    await request(app.server).get(admin('/program')).set(reader).expect(200);
    await request(app.server).put(admin('/program')).set(reader).send({ cookieDays: 60 }).expect(403);

    const reviewer = await makeAdmin('reviewer@dzone.test', ['influencers.applications.review']);
    await request(app.server).get(admin()).set(reviewer).expect(200);
    await request(app.server).post(admin(`/${id}/start-review`)).set(reviewer).expect(200);
    await request(app.server).post(admin(`/${id}/approve`)).set(reviewer).send({}).expect(403);
    await request(app.server).post(admin(`/${id}/reject`)).set(reviewer).send({ reason: 'Not a fit for us right now.' }).expect(403);

    const decider = await makeAdmin('decider@dzone.test', [
      'influencers.applications.review',
      'influencers.applications.decide',
    ]);
    await request(app.server).post(admin(`/${id}/reject`)).set(decider).send({ reason: 'Not a fit for us right now.' }).expect(200);

    // The module key `influencers` covers the application permissions too.
    const legacy = await makeAdmin('legacy@dzone.test', ['influencers']);
    await request(app.server).get(admin()).set(legacy).expect(200);
  });
});
