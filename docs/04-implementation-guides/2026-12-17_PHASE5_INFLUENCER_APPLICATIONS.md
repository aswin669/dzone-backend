# Phase 5: Influencer applications

Part of [the unified admin plan](./2026-12-15_UNIFIED_ADMIN_AND_INFLUENCER_APPLICATIONS_PLAN.md).
Phase 5 adds the public way into the partner programme that [Phase 4](./2026-12-17_PHASE4_AFFILIATE_CORE.md) built:
- A public landing page and a five-step application form, with uploads.
- An applicant status page.
- A review workflow in the admin that ends in an approved Phase 4 influencer or a rejection.
- An email outbox that sends the six programme emails.

The frontend half is in `dream-moto-frontend`, on branch `feat/phase5-influencer-applications`.

## Decisions taken

| Question | Chosen | Why / how to change |
| --- | --- | --- |
| Statuses | `PENDING → UNDER_REVIEW ⇄ INFO_REQUESTED → APPROVED \| REJECTED`, plus `WITHDRAWN` (reserved). | The plan had no "info requested" state; without it a reply would be lost in email. |
| Where applicant social profiles live | **A separate `ApplicationSocialProfile` table.** The plan reused `InfluencerSocialProfile`. | Applications keep what the applicant claimed; approval copies the profiles onto the influencer. |
| Captcha | **Cloudflare Turnstile, off until `TURNSTILE_SECRET_KEY` is set.** The form shows the widget when the backend reports `captchaRequired` and `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is set. | Set both keys together; with only the secret set, the form tells applicants it is unavailable. |
| Email | **Outbox table (`email_logs`)**, queued in the same transaction as the status change and sent after commit. Without SMTP every row is `SKIPPED`, so nothing is lost or retried forever. | SMTP settings are the existing `SMTP_*` variables (works with SES SMTP). |
| Programme settings | Stored in `StoreSettings(d-zone).affiliateConfig`: default rate, cookie days, terms version and URLs, duplicate rules. | Admin → Applications → Programme settings. |
| Upload privacy | Uploads go to the `applications` folder (Cloudinary or local). URLs are public but unguessable. | Signed URLs would need a private Cloudinary delivery type. |

## Rules

**Applying** (`POST /api/affiliate/applications`)
1. Captcha check, when it is configured.
2. `termsVersion` must equal the current one; otherwise 409 and the form reloads the terms.
3. Each social link must match its platform's host (Instagram, YouTube, Facebook, TikTok, X; Website and Other accept any host). The same profile twice is a 400.
4. Duplicate rules, each switchable in programme settings:
   - The email belongs to an **active** influencer.
   - An open application (pending, under review or info requested) has the same email, phone (digits only, last 12) or social URL (host + path, lowercased, without `www.`, `m.`, query or trailing slash).
   - A rejection of the same email less than `reapplyAfterRejectionDays` ago (default 30); the 409 says from which date they can reapply.
5. Two simultaneous submits with the same email: a partial unique index on open applications makes one of them a 409.
6. Uploads must be the right kind, less than 2 days old and not already used.
7. The application number is `INF-<year>-<6 digits>` from `influencer_application_seq`.
8. The IP address is stored only as a salted hash (`AFFILIATE_IP_SALT`).

**Uploads** (`POST /api/affiliate/uploads?kind=PHOTO|MEDIA_KIT`)
- The file type is read from its first bytes, not from the browser:
  - Photo: JPG, PNG or WebP up to 3 MB.
  - Media kit: PDF up to 10 MB.
- An upload returns an ID that the form sends with the application.

**Review** (admin)
- **Start review:** pending → under review. Emails the applicant.
- **Request info:** works from any open status.
  - Stores the message.
  - Creates a 32-byte token, of which only the SHA-256 is stored, valid 14 days.
  - Emails `/affiliate/respond?token=…`.
  - A new request replaces an unanswered link.
- **Applicant reply:**
  - Info requested → under review. The reply, an optional link and an optional media kit are saved.
  - The token is cleared, so the link works once.
  - Admins get a notification.
- **Approve:** from any open status, in one transaction. Calls `AffiliateRepository.upsertFromApplication`:
  - **New email:**
    - Creates the influencer, with the code given or one generated from the name (`DZ-NAME`, `DZ-NAME2`, …).
    - A code that is taken is a 409, and the application stays open.
  - **Email that is already an influencer** (for example a suspended or inactive one):
    - Links the application and sets the new rate and window.
    - Reactivates the influencer and resumes its paused coupons.
    - Adds any new social profiles.
  - **Optional coupon:** created for the influencer.
  - **Email:** the approval email has the referral link `${PARTNER_SITE_URL}/?ref=CODE`, plus the coupon if there is one.
- **Reject:** needs a reason, which is included in the email.
- Every change is a guarded `SELECT … FOR UPDATE` and update plus an event row, so two admins can't both decide. The loser gets a 409.
- **Suspending an influencer** (Phase 4 `POST /api/admin/affiliate/influencers/:id/status`) now emails them the reason.

**Public status** (`POST /api/affiliate/applications/status`): number plus email. A wrong number and a wrong email give the same 404 message.

**Rate limits** (per IP)

| Endpoint | Limit |
| --- | --- |
| apply | 5 per hour |
| uploads | 20 per hour |
| status | 20 per 15 minutes |
| respond (view) | 30 per 15 minutes |
| respond (send) | 10 per 15 minutes |

Under `NODE_ENV=test`, limits apply only to requests with `x-test-rate-limit: on`.

## Emails

| Template | Sent when |
| --- | --- |
| `application_submitted` | Application received (number, status link) |
| `application_under_review` | Start review |
| `application_info_requested` | Request info (message, reply link, deadline) |
| `application_approved` | Approve (code, link, rate, window, coupon) |
| `application_rejected` | Reject (reason, when they can reapply) |
| `influencer_suspended` | An influencer is suspended |

Templates are in `src/services/email/templates.ts`. Each has an HTML version and a plain-text version, and every value is escaped.

**Outbox behaviour:** `EmailOutbox.dispatch` runs after commit and never throws. A job every `EMAIL_RETRY_INTERVAL_MINUTES` (default 10; not in tests) retries rows that are queued or failed, older than a minute, with fewer than 5 attempts.

## API

Public, under `/api/affiliate`:

| Method | Path | |
| --- | --- | --- |
| GET | `/program` | Commission rate, cookie days, terms version and URLs, `captchaRequired` |
| POST | `/uploads?kind=` | Multipart `file` → `{ uploadId }` |
| POST | `/applications` | Submit → `{ applicationNumber, status }` |
| POST | `/applications/status` | `{ applicationNumber, email }` |
| GET | `/applications/respond?token=` | The open information request |
| POST | `/applications/respond` | `{ token, response, portfolioUrl?, mediaKitUploadId? }` |

Admin, under `/api/admin/influencer-applications`. Storefront-scoped admins are refused (403).

| Method | Path | Permission |
| --- | --- | --- |
| GET | `/` (filters `status`, `platform`, `category`, `search`, `from`, `to`; response has `counts` by status) | `influencers.applications.review` |
| GET | `/:id` (timeline, notes, linked influencer, related applications) | review |
| POST | `/:id/start-review`, `/:id/request-info`, `/:id/notes` | review |
| POST | `/:id/approve`, `/:id/reject` | review **and** `influencers.applications.decide` |
| GET / PUT | `/program` | `influencers.read` / `influencers.write` |

The legacy module key `influencers` grants both new permissions.

## Schema (migration `20261217150000_phase5_influencer_applications`)

- Enums: `ApplicationStatus`, `ApplicationActor`, `ApplicationUploadKind`, `EmailStatus`.
- Tables: `influencer_applications`, `application_social_profiles`, `influencer_application_events`, `influencer_application_notes`, `application_uploads`, `email_logs`.
- `influencers.applicationId`: unique, set to null if the application is deleted.
- Added by hand to the generated SQL:
  - Partial unique index `influencer_applications_open_email_key` on `emailNormalized`, for open statuses only.
  - Check constraint `totalFollowers >= 0`.
  - Sequence `influencer_application_seq`.
- `test/global-setup.ts` now also applies `CREATE UNIQUE INDEX IF NOT EXISTS` statements from migrations, because `prisma db push` can't express partial indexes.

New environment variables (see `.env.example`):
- `PARTNER_SITE_URL`: falls back to `FRONTEND_URL`.
- `TURNSTILE_SECRET_KEY`.
- `EMAIL_RETRY_INTERVAL_MINUTES`.

Frontend: `NEXT_PUBLIC_TURNSTILE_SITE_KEY`.

## Frontend

**Public pages**

| Path | What it does |
| --- | --- |
| `/affiliate` | Landing page; the live rate and window come from `/program`. |
| `/affiliate/apply` | Five-step form: about you, channels, audience, your work, review and consent. Validates each step; the draft is kept in `sessionStorage`; uploads go out as soon as a file is picked. |
| `/affiliate/apply/success` | Confirmation. |
| `/affiliate/status` | Status lookup. |
| `/affiliate/respond?token=` | Reply to an information request. |

The D-Zone footer links to `/affiliate`.

**Admin**
- **`/admin/influencers/applications`:** status tabs with counts, search, platform and date filters, and the programme settings dialog.
- **`/admin/influencers/applications/[id]`:**
  - Contact, channels, content, answers, the applicant's reply and consent.
  - Notes, timeline and related applications.
  - Action bar: start review, request info, approve (code, rate, window, optional coupon), reject (reason).
- **Sidebar:** an "Applications" item with a red badge counting pending applications. It refreshes on navigation and every 2 minutes.

## Tests

`test/influencer-applications.e2e-spec.ts` (7 tests) covers:
- Programme terms, and uploads checked by content.
- Submit, receipt email (`SKIPPED`), admin notification, and status lookup with the same 404 for a wrong number or a wrong email.
- Validation, duplicate rules by email, phone and social URL, and the concurrent double submit (one 201, one 409).
- Review → request info → one-time reply link → note → reject, the reapply window, and related applications.
- Approve → influencer with code, rate, window, profiles and coupon, the approval email, active-partner blocking, and a taken code giving 409.
- List filters and counts, and the suspension email.
- The rate limit, and review/decide permissions (scoped admin, reader, reviewer, decider, legacy key).

Full suite: 19 suites, 87 tests. Migrations replay cleanly on an empty database with no drift.

## Known gaps

- Uploads that are never attached to an application are not cleaned up. A periodic job should delete rows (and files) older than 2 days with `applicationId` null.
- There is no applicant "withdraw" endpoint yet; `WITHDRAWN` exists in the enum only.
- Social follower counts are self-reported. Nothing verifies them against the platforms.
- Captcha and SMTP are only active once their keys are set in production.
