import PDFDocument from 'pdfkit';

import type { StoreSlug } from '../../../domain/types/catalog';
import type { OrderEntity, RefundEntity } from '../../../domain/types/order';
import type { StoreSettingsEntity } from '../../../domain/types/settings';

const STORE_NAMES: Record<StoreSlug, string> = {
  'd-zone': 'D-Zone',
  'dream-moto': 'Dream Moto',
  'dream-decore': 'Decore Dreams',
};

/**
 * The built-in PDF fonts only cover Latin-1, so anything else (the rupee
 * sign, other scripts) would print as garbage. Swap the rupee sign and
 * replace the rest.
 */
function pdfText(value: string | null | undefined): string {
  return String(value ?? '')
    .replace(/₹/g, 'Rs.')
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, '?');
}

function money(n: number): string {
  return `Rs. ${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function date(d: Date): string {
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

/** True when an invoice may be issued for the order. */
export function invoiceBlocker(order: OrderEntity): string | null {
  if (order.invoiceNumber) return null; // once issued, always downloadable
  if (order.orderStatus === 'CANCELLED') {
    return 'Cancelled orders are not invoiced';
  }
  if (order.paymentMethod === 'ONLINE' && order.paymentStatus === 'PENDING') {
    return 'The invoice is issued once the online payment is received';
  }
  if (order.paymentStatus === 'FAILED') {
    return 'Payment for this order failed';
  }
  return null;
}

/**
 * Tax invoice for one storefront order. Prices on the storefronts include
 * GST, so tax is shown as the part of the goods value it already contains.
 */
export function renderInvoicePdf(
  order: OrderEntity,
  settings: StoreSettingsEntity | null,
  refunds: RefundEntity[],
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 48, info: {
      Title: `Invoice ${order.invoiceNumber ?? order.orderNumber}`,
      Author: settings?.storeName ?? STORE_NAMES[order.store],
    } });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const left = doc.page.margins.left;
    const right = doc.page.width - doc.page.margins.right;
    const width = right - left;

    // Seller
    doc.font('Helvetica-Bold').fontSize(18)
      .text(pdfText(settings?.storeName ?? STORE_NAMES[order.store]), left, 48);
    doc.font('Helvetica').fontSize(9).fillColor('#444');
    if (settings?.address) doc.text(pdfText(settings.address), { width: width / 2 });
    if (settings?.gstin) doc.text(`GSTIN: ${pdfText(settings.gstin)}`);
    const contact = [settings?.supportEmail, settings?.supportPhone].filter(Boolean).join('  |  ');
    if (contact) doc.text(pdfText(contact));

    // Invoice meta (right column)
    doc.fillColor('#000').font('Helvetica-Bold').fontSize(14)
      .text('TAX INVOICE', left, 48, { width, align: 'right' });
    doc.font('Helvetica').fontSize(9);
    const meta: Array<[string, string]> = [
      ['Invoice No.', order.invoiceNumber ?? '-'],
      ['Invoice Date', order.invoicedAt ? date(order.invoicedAt) : '-'],
      ['Order No.', order.orderNumber],
      ['Order Date', date(order.createdAt)],
      ['Payment', `${order.paymentMethod} / ${order.paymentStatus.replace('_', ' ')}`],
    ];
    for (const [k, v] of meta) {
      doc.text(`${k}: ${pdfText(v)}`, left, undefined, { width, align: 'right' });
    }

    if (order.orderStatus === 'CANCELLED') {
      doc.moveDown(0.5).font('Helvetica-Bold').fillColor('#B91C1C')
        .text('ORDER CANCELLED', left, undefined, { width, align: 'right' })
        .fillColor('#000').font('Helvetica');
    }

    // Parties
    const partiesTop = Math.max(doc.y, 150) + 16;
    doc.moveTo(left, partiesTop - 8).lineTo(right, partiesTop - 8).strokeColor('#DDD').stroke();
    const half = width / 2 - 8;
    const addr = order.shippingAddress;
    doc.font('Helvetica-Bold').fontSize(10).text('Bill To', left, partiesTop);
    doc.font('Helvetica').fontSize(9)
      .text(pdfText(order.customerName), { width: half })
      .text(pdfText(order.customerEmail), { width: half })
      .text(pdfText(order.customerPhone), { width: half });
    const billBottom = doc.y;
    doc.font('Helvetica-Bold').fontSize(10).text('Ship To', left + width / 2, partiesTop);
    doc.font('Helvetica').fontSize(9).text(
      pdfText(
        [
          addr.line1,
          addr.line2,
          `${addr.city}, ${addr.state} ${addr.postalCode}`,
          addr.country,
        ].filter(Boolean).join('\n'),
      ),
      left + width / 2,
      undefined,
      { width: half },
    );
    let y = Math.max(billBottom, doc.y) + 18;

    // Items
    const cols = { no: left, item: left + 24, qty: left + width - 200, price: left + width - 150, amount: left + width - 75 };
    const header = (top: number) => {
      doc.rect(left, top - 4, width, 18).fill('#F3F4F6').fillColor('#000');
      doc.font('Helvetica-Bold').fontSize(9)
        .text('#', cols.no, top, { width: 20 })
        .text('Item', cols.item, top, { width: cols.qty - cols.item - 8 })
        .text('Qty', cols.qty, top, { width: 40, align: 'right' })
        .text('Unit Price', cols.price, top, { width: 70, align: 'right' })
        .text('Amount', cols.amount, top, { width: 75, align: 'right' });
      return top + 20;
    };
    y = header(y);
    doc.font('Helvetica').fontSize(9);
    order.items.forEach((item, i) => {
      const variant = [item.size, item.color].filter(Boolean).join(' / ');
      const label = pdfText(variant ? `${item.name} (${variant})` : item.name);
      const h = doc.heightOfString(label, { width: cols.qty - cols.item - 8 });
      if (y + h > doc.page.height - 160) {
        doc.addPage();
        y = header(doc.page.margins.top);
        doc.font('Helvetica').fontSize(9);
      }
      doc.text(String(i + 1), cols.no, y, { width: 20 })
        .text(label, cols.item, y, { width: cols.qty - cols.item - 8 })
        .text(String(item.qty), cols.qty, y, { width: 40, align: 'right' })
        .text(money(item.price), cols.price, y, { width: 70, align: 'right' })
        .text(money(item.price * item.qty), cols.amount, y, { width: 75, align: 'right' });
      y += Math.max(h, 12) + 6;
    });

    // Totals
    doc.moveTo(left, y).lineTo(right, y).strokeColor('#DDD').stroke();
    y += 8;
    const goods = Number((order.subtotal - order.discount).toFixed(2));
    const rate = settings?.taxPercentage ?? 18;
    const gst = Number(((goods * rate) / (100 + rate)).toFixed(2));
    const totals: Array<[string, string, boolean?]> = [
      ['Subtotal', money(order.subtotal)],
      ...(order.discount > 0
        ? [[`Discount${order.couponCode ? ` (${order.couponCode})` : ''}`, `- ${money(order.discount)}`] as [string, string]]
        : []),
      ['Shipping', order.shippingFee > 0 ? money(order.shippingFee) : 'Free'],
      ['Total', money(order.total), true],
    ];
    for (const [k, v, bold] of totals) {
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 11 : 9)
        .text(pdfText(k), cols.price - 120, y, { width: 190, align: 'right' })
        .text(v, cols.amount, y, { width: 75, align: 'right' });
      y += bold ? 18 : 14;
    }
    doc.font('Helvetica').fontSize(8).fillColor('#444')
      .text(
        `Prices include GST. Taxable value ${money(goods - gst)}, GST @${rate}% ${money(gst)}.`,
        left, y + 4, { width },
      );

    const processed = refunds.filter((r) => r.status === 'PROCESSED');
    if (processed.length) {
      const refunded = processed.reduce((s, r) => s + r.amount, 0);
      doc.moveDown(0.5).fillColor('#B91C1C')
        .text(`Refunded: ${money(refunded)} (${processed.length} refund${processed.length > 1 ? 's' : ''})`, left, undefined, { width });
    }

    doc.fillColor('#888').fontSize(8)
      .text('This is a computer-generated invoice and does not need a signature.',
        left, doc.page.height - doc.page.margins.bottom - 12, { width, align: 'center' });

    doc.end();
  });
}
