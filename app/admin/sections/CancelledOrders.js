'use client';
import { useState } from 'react';

// Orders cancelled in a client's store that still need something from S&A:
// a label to cancel, or a choice about the shipping on an order that had already shipped.
const hasLabel = (o) => o.label?.status === 'bought' || o.label?.status === 'buying';
const owed = (o) => Number(o.shipping?.paid || 0);
const billedOn = (o) => (String(o.shipping?.invoice || '').startsWith('INV-') ? o.shipping.invoice : null);

export const cancelledAfterShipping = (o) => o.status === 'shipped' && !!o.cancelledAt;

/** The short tag shown on an order in the list. */
export function cancelTag(o) {
  if (cancelledAfterShipping(o)) return 'Cancelled after shipping';
  if (o.status === 'cancelled' && hasLabel(o)) return 'Label to cancel';
  return null;
}

const quiet = { padding: '9px 12px', background: 'transparent', color: '#f4f4f5', border: '1px solid #34343a', fontWeight: 700, fontSize: 13, cursor: 'pointer' };
const main = { padding: '9px 12px', background: '#ffc800', color: '#000', border: 'none', fontWeight: 800, fontSize: 13, cursor: 'pointer' };

function useDecide(onChanged) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function decide(orderId, bill) {
    setBusy(true); setError('');
    try {
      const res = await fetch('/api/admin/shipping-invoices', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orderId, bill }) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) setError(out.error || 'That did not save.');
    } catch {
      setError('Network problem. Try again.');
    }
    await onChanged();
    setBusy(false);
  }
  return { busy, error, decide };
}

// What can be chosen for one order cancelled after shipping.
function Choice({ order, busy, decide }) {
  const invoice = billedOn(order);
  const button = (label, bill, style) => <button type="button" disabled={busy} onClick={() => decide(order.id, bill)} style={style}>{label}</button>;
  if (invoice) return order.cancelBilling ? null : button('Keep it billed', true, quiet);
  if (owed(order) <= 0) return order.cancelBilling ? null : button('Got it', false, quiet);
  return (
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      {order.cancelBilling !== 'bill' && button(`Bill the $${owed(order).toFixed(2)}`, true, main)}
      {order.cancelBilling !== 'skip' && button('Do not bill', false, quiet)}
    </div>
  );
}

function explain(order) {
  const invoice = billedOn(order);
  if (invoice) return `Its shipping is already on ${invoice}. To take it off, delete that invoice in Billing.`;
  if (owed(order) <= 0) return 'No shipping was charged, so there is nothing to bill.';
  if (order.cancelBilling === 'bill') return 'Its shipping will be billed.';
  if (order.cancelBilling === 'skip') return 'Its shipping will not be billed.';
  return `The customer paid $${owed(order).toFixed(2)} for shipping. Should your client still pay it?`;
}

/** The notice inside one order. */
export function CancelBanner({ order, onChanged }) {
  const { busy, error, decide } = useDecide(onChanged);
  if (!order.cancelledAt && order.status !== 'cancelled') return null;
  const after = cancelledAfterShipping(order);
  return (
    <div style={{ padding: '12px', border: '1px solid rgba(248,113,113,0.6)', background: 'rgba(248,113,113,0.1)', display: 'grid', gap: 8 }}>
      <div style={{ color: '#fca5a5', fontWeight: 800, fontSize: 14 }}>{after ? "Cancelled in the client's store after it shipped" : "Cancelled in the client's store. Do not print or ship it."}</div>
      {after && <div style={{ fontSize: 13, color: '#f4f4f5' }}>{explain(order)}</div>}
      {after && <Choice order={order} busy={busy} decide={decide} />}
      {error && <div style={{ fontSize: 13, color: '#fca5a5' }}>{error}</div>}
    </div>
  );
}

/** The list above the orders. */
export default function CancelledOrders({ orders, onOpen, onChanged }) {
  const { busy, error, decide } = useDecide(onChanged);
  const waiting = (orders || []).filter((o) => (o.status === 'cancelled' && hasLabel(o)) || (cancelledAfterShipping(o) && !o.cancelBilling));
  if (waiting.length === 0) return null;
  return (
    <div style={{ background: '#121214', border: '1px solid rgba(248,113,113,0.6)', padding: 16, display: 'grid', gap: 12, marginBottom: 18 }}>
      <div style={{ fontWeight: 800, color: '#fca5a5', fontSize: 15 }}>Cancelled orders that need you</div>
      {error && <div style={{ fontSize: 13, color: '#fca5a5' }}>{error}</div>}
      {waiting.map((o) => (
        <div key={o.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 240px' }}>
            <div style={{ color: '#f4f4f5', fontSize: 14 }}><b>{o.name}</b> · {o.clientName || o.shop} · {cancelTag(o)}</div>
            <div style={{ fontSize: 12, color: '#b3b3bc', marginTop: 3 }}>{cancelledAfterShipping(o) ? explain(o) : 'A shipping label was bought. Cancel it to ask for the postage back.'}</div>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {cancelledAfterShipping(o) && <Choice order={o} busy={busy} decide={decide} />}
            <button type="button" onClick={() => onOpen(o)} style={cancelledAfterShipping(o) ? quiet : main}>Open order</button>
          </div>
        </div>
      ))}
    </div>
  );
}
