import { BUSINESS } from './business';
import { page, senderAddress } from './designEmail';

// Tells S&A that a client's store order came in or was cancelled (sent through Resend).
// Names and item titles come from the client's store, so everything is escaped before it goes into the email.
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);

export function orderAlert(o, origin) {
  const cancelled = o.event === 'cancelled';
  const client = oneLine(o.client || o.shop) || 'a client';
  const name = oneLine(o.name) || 'an order';
  const paid = o.shippingPaid != null ? `$${Number(o.shippingPaid).toFixed(2)}` : null;
  const items = (o.items || []).slice(0, 20).map((i) => `${Number(i.quantity) || 1}x ${esc(i.title)}${i.variant ? ` (${esc(i.variant)})` : ''}`).join('<br>');

  const lines = [`<strong>${esc(client)}</strong> · order <strong>${esc(name)}</strong>${o.customer ? ` · ${esc(o.customer)}` : ''}`];
  if (items) lines.push(items);
  if (!cancelled) {
    if (paid) lines.push(`Customer paid ${paid} for shipping${o.shippingMethod ? ` (${esc(o.shippingMethod)})` : ''}.`);
  } else if (o.shipped) {
    lines.push('<strong>It was already marked shipped.</strong>');
    if (o.invoice) lines.push(`Its shipping is already on invoice ${esc(o.invoice)}.`);
    else if (Number(o.shippingPaid) > 0) lines.push(`Open the admin to decide whether to bill the ${paid} shipping.`);
  } else {
    lines.push('<strong>Do not print or ship it.</strong>');
    if (o.hasLabel) lines.push('A shipping label was bought for it. Cancel the label in the admin to ask for the postage back.');
  }

  const title = cancelled ? 'Order cancelled' : 'New order';
  return {
    subject: cancelled ? `CANCELLED: order ${name} from ${client}` : `New order ${name} from ${client}`,
    html: page({ origin, link: `${origin}/admin`, button: 'Open admin', title, body: lines.join('<br><br>'), note: 'Sent by your S&A client portal. Find it under S&A POD.' }),
  };
}

/** Returns { sent } or { sent: false, retry } and never throws. */
export async function sendOrderAlert(order, origin) {
  if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) return { sent: false, retry: false };
  try {
    const { subject, html } = orderAlert(order, origin);
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: senderAddress(process.env.EMAIL_FROM), to: [BUSINESS.email], subject, html }),
    });
    return res.ok ? { sent: true } : { sent: false, retry: true };
  } catch {
    return { sent: false, retry: true };
  }
}
