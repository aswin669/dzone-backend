/**
 * Influencer programme emails. Each returns subject, HTML and a plain-text
 * fallback. Every value from the applicant or an admin is HTML-escaped.
 */

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

const BRAND = 'D-Zone Partner Programme';

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const paragraphs = (text: string) =>
  escapeHtml(text)
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 12px">${p.replace(/\n/g, '<br>')}</p>`)
    .join('');

function layout(opts: {
  heading: string;
  bodyHtml: string;
  cta?: { label: string; url: string };
}): string {
  const cta = opts.cta
    ? `<p style="margin:20px 0"><a href="${escapeHtml(opts.cta.url)}" style="background:#ED1F24;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:6px;font-weight:600;display:inline-block">${escapeHtml(opts.cta.label)}</a></p>`
    : '';
  return `<!doctype html>
<html><body style="margin:0;background:#f4f4f5;font-family:Arial,Helvetica,sans-serif;color:#111111">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:24px 0">
<tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:10px;overflow:hidden">
<tr><td style="background:#111111;color:#ffffff;padding:18px 24px;font-size:16px;font-weight:700">${BRAND}</td></tr>
<tr><td style="padding:24px;font-size:14px;line-height:1.6">
<h1 style="font-size:20px;margin:0 0 16px">${escapeHtml(opts.heading)}</h1>
${opts.bodyHtml}
${cta}
</td></tr>
<tr><td style="padding:16px 24px;border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280">You are receiving this because you applied to the ${BRAND}. Please do not reply to this automated email.</td></tr>
</table>
</td></tr></table>
</body></html>`;
}

const kv = (rows: Array<[string, string]>) =>
  `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 16px;font-size:14px">${rows
    .map(
      ([k, v]) =>
        `<tr><td style="padding:4px 16px 4px 0;color:#6b7280">${escapeHtml(k)}</td><td style="padding:4px 0;font-weight:600">${escapeHtml(v)}</td></tr>`,
    )
    .join('')}</table>`;

const kvText = (rows: Array<[string, string]>) => rows.map(([k, v]) => `${k}: ${v}`).join('\n');

const firstName = (full: string) => full.trim().split(/\s+/)[0] || full;

// 1. Submitted -----------------------------------------------------------------
export function applicationSubmittedEmail(v: {
  name: string;
  applicationNumber: string;
  statusUrl: string;
}): RenderedEmail {
  const rows: Array<[string, string]> = [['Application number', v.applicationNumber]];
  return {
    subject: `We received your application (${v.applicationNumber})`,
    html: layout({
      heading: `Thanks for applying, ${firstName(v.name)}!`,
      bodyHtml:
        paragraphs('Your application to become a D-Zone partner has been received. Our team reviews every application by hand and usually replies within 5 working days.') +
        kv(rows) +
        paragraphs('Keep this number. You can check the status at any time with it and your email address.'),
      cta: { label: 'Check application status', url: v.statusUrl },
    }),
    text: `Hi ${firstName(v.name)},\n\nYour application to become a D-Zone partner has been received. We usually reply within 5 working days.\n\n${kvText(rows)}\n\nCheck your status: ${v.statusUrl}\n\n${BRAND}`,
  };
}

// 2. Under review ------------------------------------------------------------
export function applicationUnderReviewEmail(v: {
  name: string;
  applicationNumber: string;
  statusUrl: string;
}): RenderedEmail {
  return {
    subject: `Your application is under review (${v.applicationNumber})`,
    html: layout({
      heading: 'Your application is being reviewed',
      bodyHtml: paragraphs(
        `Hi ${firstName(v.name)}, a member of our partnerships team has started reviewing application ${v.applicationNumber}. We will email you as soon as there is a decision.`,
      ),
      cta: { label: 'Check application status', url: v.statusUrl },
    }),
    text: `Hi ${firstName(v.name)},\n\nOur partnerships team has started reviewing application ${v.applicationNumber}. We will email you when there is a decision.\n\nStatus: ${v.statusUrl}\n\n${BRAND}`,
  };
}

// 3. Information requested ---------------------------------------------------
export function applicationInfoRequestedEmail(v: {
  name: string;
  applicationNumber: string;
  message: string;
  respondUrl: string;
  expiresAt: Date;
}): RenderedEmail {
  const until = v.expiresAt.toUTCString().slice(0, 16);
  return {
    subject: `We need a little more information (${v.applicationNumber})`,
    html: layout({
      heading: 'A quick question about your application',
      bodyHtml:
        paragraphs(`Hi ${firstName(v.name)}, before we can decide on application ${v.applicationNumber} we need the following from you:`) +
        `<blockquote style="margin:0 0 16px;padding:12px 16px;background:#f9fafb;border-left:3px solid #ED1F24">${paragraphs(v.message)}</blockquote>` +
        paragraphs(`Use the button below to reply. The link works once and expires on ${until}.`),
      cta: { label: 'Reply to the request', url: v.respondUrl },
    }),
    text: `Hi ${firstName(v.name)},\n\nBefore we can decide on application ${v.applicationNumber} we need:\n\n${v.message}\n\nReply here (one use, expires ${until}): ${v.respondUrl}\n\n${BRAND}`,
  };
}

// 4. Approved ----------------------------------------------------------------
export function applicationApprovedEmail(v: {
  name: string;
  applicationNumber: string;
  referralCode: string;
  referralLink: string;
  commissionRate: number;
  cookieDays: number;
  coupon?: { code: string; description: string } | null;
}): RenderedEmail {
  const rows: Array<[string, string]> = [
    ['Referral code', v.referralCode],
    ['Referral link', v.referralLink],
    ['Commission', `${v.commissionRate}% of the order value (after discounts, excluding shipping)`],
    ['Link window', `${v.cookieDays} days`],
  ];
  if (v.coupon) rows.push(['Your coupon', `${v.coupon.code} (${v.coupon.description})`]);
  return {
    subject: `Welcome to the D-Zone Partner Programme!`,
    html: layout({
      heading: `You're in, ${firstName(v.name)}!`,
      bodyHtml:
        paragraphs(`Application ${v.applicationNumber} has been approved. Share your link or coupon with your audience; every order they place on D-Zone, Dream Moto or Decore Dreams earns you commission.`) +
        kv(rows) +
        paragraphs('Commission is confirmed once the order is delivered and its return window has passed, and is then paid out to you.'),
      cta: { label: 'Open your referral link', url: v.referralLink },
    }),
    text: `Hi ${firstName(v.name)},\n\nApplication ${v.applicationNumber} has been approved.\n\n${kvText(rows)}\n\nCommission is confirmed once the order is delivered and its return window has passed.\n\n${BRAND}`,
  };
}

// 5. Rejected ----------------------------------------------------------------
export function applicationRejectedEmail(v: {
  name: string;
  applicationNumber: string;
  reason: string;
  reapplyAfterDays: number;
}): RenderedEmail {
  const again =
    v.reapplyAfterDays > 0
      ? `You are welcome to apply again after ${v.reapplyAfterDays} days.`
      : 'You are welcome to apply again in the future.';
  return {
    subject: `Update on your application (${v.applicationNumber})`,
    html: layout({
      heading: 'Thank you for your interest',
      bodyHtml:
        paragraphs(`Hi ${firstName(v.name)}, thank you for applying to the ${BRAND}. After reviewing application ${v.applicationNumber}, we are not able to accept it at this time.`) +
        `<p style="margin:0 0 12px"><strong>Reason:</strong></p>` +
        `<blockquote style="margin:0 0 16px;padding:12px 16px;background:#f9fafb;border-left:3px solid #9ca3af">${paragraphs(v.reason)}</blockquote>` +
        paragraphs(again),
    }),
    text: `Hi ${firstName(v.name)},\n\nAfter reviewing application ${v.applicationNumber}, we are not able to accept it at this time.\n\nReason: ${v.reason}\n\n${again}\n\n${BRAND}`,
  };
}

// 6. Suspended ---------------------------------------------------------------
export function influencerSuspendedEmail(v: { name: string; reason: string }): RenderedEmail {
  return {
    subject: 'Your D-Zone partner account has been suspended',
    html: layout({
      heading: 'Your partner account is suspended',
      bodyHtml:
        paragraphs(`Hi ${firstName(v.name)}, your participation in the ${BRAND} has been suspended. While suspended, your referral link and coupons do not earn commission.`) +
        `<p style="margin:0 0 12px"><strong>Reason:</strong></p>` +
        `<blockquote style="margin:0 0 16px;padding:12px 16px;background:#f9fafb;border-left:3px solid #ED1F24">${paragraphs(v.reason)}</blockquote>` +
        paragraphs('If you believe this is a mistake, contact our partnerships team.'),
    }),
    text: `Hi ${firstName(v.name)},\n\nYour participation in the ${BRAND} has been suspended. Your referral link and coupons do not earn commission while suspended.\n\nReason: ${v.reason}\n\n${BRAND}`,
  };
}
