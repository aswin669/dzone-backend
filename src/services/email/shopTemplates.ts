import type { StoreSlug } from '../../domain/types/catalog';
import type { OrderEntity } from '../../domain/types/order';
import { escapeHtml, type RenderedEmail } from './templates';

/** Emails to shoppers: orders, refunds, returns and account messages. */

const STORES: Record<StoreSlug, { name: string; accent: string; path: string }> = {
  'd-zone': { name: 'D-Zone', accent: '#ED1F24', path: '/shop' },
  'dream-moto': { name: 'Dream Moto', accent: '#ED1F24', path: '/dream-moto-store' },
  'dream-decore': { name: 'Decore Dreams', accent: '#8A6A1F', path: '/dream-decore' },
};

export type OrderEmailKind = 'confirmed' | 'shipped' | 'delivered' | 'cancelled';

const rupees = (n: number) =>
  `₹${n.toLocaleString('en-IN', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;

const firstName = (full: string | null) => full?.trim().split(/\s+/)[0] || 'there';

const para = (text: string) => `<p style="margin:0 0 12px">${escapeHtml(text)}</p>`;

function layout(v: {
  brand: string;
  accent: string;
  heading: string;
  body: string;
  cta?: { label: string; url: string };
  footer: string;
}): string {
  const cta = v.cta
    ? `<p style="margin:20px 0 0"><a href="${escapeHtml(v.cta.url)}" style="background:${v.accent};color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:6px;font-weight:600;display:inline-block">${escapeHtml(v.cta.label)}</a></p>`
    : '';
  return `<!doctype html>
<html><body style="margin:0;background:#f4f4f5;font-family:Arial,Helvetica,sans-serif;color:#111111">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:24px 0"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:10px;overflow:hidden">
<tr><td style="background:#111111;color:#ffffff;padding:18px 24px;font-size:16px;font-weight:700">${escapeHtml(v.brand)}</td></tr>
<tr><td style="padding:24px;font-size:14px;line-height:1.6"><h1 style="font-size:20px;margin:0 0 16px">${escapeHtml(v.heading)}</h1>
${v.body}
${cta}
</td></tr>
<tr><td style="padding:16px 24px;border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280">${escapeHtml(v.footer)}</td></tr>
</table></td></tr></table></body></html>`;
}

function itemsHtml(o: OrderEntity): string {
  const row = (label: string, value: string, strong = false) =>
    `<tr><td style="padding:6px 0;${strong ? 'font-weight:700;border-top:1px solid #e5e7eb' : ''}">${escapeHtml(label)}</td><td align="right" style="padding:6px 0;${strong ? 'font-weight:700;border-top:1px solid #e5e7eb' : ''}">${escapeHtml(value)}</td></tr>`;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 16px;font-size:14px">${o.items
    .map((i) => row(itemLabel(i), rupees(i.price * i.qty)))
    .join('')}${o.discount > 0 ? row(`Discount${o.couponCode ? ` (${o.couponCode})` : ''}`, `−${rupees(o.discount)}`) : ''}${row('Delivery', o.shippingFee > 0 ? rupees(o.shippingFee) : 'Free')}${row('Total', rupees(o.total), true)}</table>`;
}

function itemLabel(i: OrderEntity['items'][number]): string {
  const variant = [i.size, i.color].filter(Boolean).join(' / ');
  return `${i.name}${variant ? ` (${variant})` : ''} × ${i.qty}`;
}

function addressLine(o: OrderEntity): string {
  const a = o.shippingAddress;
  return [a.line1, a.line2, a.city, `${a.state} ${a.postalCode}`].filter(Boolean).join(', ');
}

function lines(o: OrderEntity, kind: OrderEmailKind): { subject: string; heading: string; text: string[] } {
  const store = STORES[o.store].name;
  switch (kind) {
    case 'confirmed':
      return {
        subject: `Order ${o.orderNumber} confirmed`,
        heading: `Thanks for your order, ${firstName(o.customerName)}!`,
        text: [
          `We have your ${store} order ${o.orderNumber} and are getting it ready.`,
          o.paymentMethod === 'COD'
            ? `Please keep ${rupees(o.total)} ready to pay on delivery.`
            : 'Your payment was received.',
          `Delivering to: ${addressLine(o)}`,
        ],
      };
    case 'shipped':
      return {
        subject: `Order ${o.orderNumber} is on its way`,
        heading: 'Your order has shipped',
        text: [
          `Order ${o.orderNumber} has left us${o.courier ? ` with ${o.courier}` : ''}.`,
          ...(o.awb ? [`Tracking number: ${o.awb}`] : []),
          ...(o.paymentMethod === 'COD' && o.paymentStatus === 'PENDING'
            ? [`Please keep ${rupees(o.total)} ready to pay on delivery.`]
            : []),
        ],
      };
    case 'delivered':
      return {
        subject: `Order ${o.orderNumber} was delivered`,
        heading: 'Your order was delivered',
        text: [
          `Order ${o.orderNumber} has been delivered. We hope you like it.`,
          'If something is not right, you can ask for a return from My Orders within the return window.',
        ],
      };
    case 'cancelled':
      return {
        subject: `Order ${o.orderNumber} was cancelled`,
        heading: 'Your order was cancelled',
        text: [
          `Order ${o.orderNumber} has been cancelled.`,
          ...(o.cancelReason ? [`Reason: ${o.cancelReason}`] : []),
          ...(['PAID', 'PARTIALLY_REFUNDED'].includes(o.paymentStatus)
            ? ['You have already paid, so we will send your money back. We will email you when it is done.']
            : []),
        ],
      };
  }
}

export function orderEmail(o: OrderEntity, kind: OrderEmailKind, siteUrl: string): RenderedEmail {
  const store = STORES[o.store];
  const m = lines(o, kind);
  const url = o.trackingUrl && kind === 'shipped' ? o.trackingUrl : `${siteUrl}${store.path}`;
  const cta = { label: o.trackingUrl && kind === 'shipped' ? 'Track parcel' : `Open ${store.name}`, url };
  return {
    subject: `${m.subject} – ${store.name}`,
    html: layout({
      brand: store.name,
      accent: store.accent,
      heading: m.heading,
      body: m.text.map(para).join('') + itemsHtml(o),
      cta,
      footer: `You are receiving this because of your order ${o.orderNumber} at ${store.name}.`,
    }),
    text: [
      m.heading,
      '',
      ...m.text,
      '',
      ...o.items.map((i) => `${itemLabel(i)}: ${rupees(i.price * i.qty)}`),
      `Total: ${rupees(o.total)}`,
      '',
      `${cta.label}: ${url}`,
    ].join('\n'),
  };
}

export function noticeEmail(v: {
  store: StoreSlug | null;
  subject: string;
  heading: string;
  text: string[];
  cta?: { label: string; url: string };
  footer: string;
}): RenderedEmail {
  const store = STORES[v.store ?? 'd-zone'];
  return {
    subject: v.subject,
    html: layout({
      brand: store.name,
      accent: store.accent,
      heading: v.heading,
      body: v.text.map(para).join(''),
      cta: v.cta,
      footer: v.footer,
    }),
    text: [v.heading, '', ...v.text, ...(v.cta ? ['', `${v.cta.label}: ${v.cta.url}`] : [])].join('\n'),
  };
}

export { firstName, rupees };
