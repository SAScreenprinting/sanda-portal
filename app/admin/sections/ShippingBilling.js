'use client';
import { useState } from 'react';

// Shipping that clients' buyers paid on shipped orders and S&A has not billed yet: one invoice per client.
const cents = (v) => Math.round(Number(v || 0) * 100) || 0;
const dollars = (c) => `$${(c / 100).toFixed(2)}`;

export default function ShippingBilling({ orders, onChanged }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  const clients = new Map();
  const stuck = new Map();
  for (const o of orders || []) {
    const s = o.shipping || {};
    if (String(s.invoice || '').startsWith('pending:')) {
      const token = s.invoice.slice('pending:'.length);
      stuck.set(token, [...(stuck.get(token) || []), o]);
    } else if (o.status === 'shipped' && !s.invoice && cents(s.paid) > 0 && (o.currency || 'USD') === 'USD' && (!o.cancelledAt || o.cancelBilling === 'bill')) {
      clients.set(o.clientId, [...(clients.get(o.clientId) || []), o]);
    }
  }
  if (clients.size === 0 && stuck.size === 0 && !msg) return null;

  async function bill(clientId, name, list) {
    const total = dollars(list.reduce((n, o) => n + cents(o.shipping.paid), 0));
    if (!window.confirm(`Create a ${total} invoice for ${name}, for shipping on ${list.length} order${list.length === 1 ? '' : 's'}? It appears on their Billing page and they are emailed.`)) return;
    setBusy(true); setMsg(null);
    try {
      const res = await fetch('/api/admin/shipping-invoices', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clientId }) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) { setMsg({ ok: false, text: out.error || 'Could not create the invoice.' }); return; }
      const mail = await fetch('/api/notify/invoice', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ invoiceId: out.invoice.id }) })
        .then((r) => r.json()).catch(() => ({}));
      setMsg({ ok: true, text: `Invoice ${out.invoice.invoice_number} for $${Number(out.invoice.amount).toFixed(2)} created. ${mail.sent ? 'They were emailed.' : 'No email was sent.'}` });
    } catch {
      setMsg({ ok: false, text: 'Network problem. Check the Billing page before trying again.' });
    } finally {
      await onChanged();
      setBusy(false);
    }
  }

  async function reset(token) {
    if (!window.confirm('Only reset this if the Billing page has NO invoice for these orders. If it has one, delete that invoice first, or they will be billed twice.')) return;
    setBusy(true); setMsg(null);
    const res = await fetch(`/api/admin/shipping-invoices?token=${encodeURIComponent(token)}`, { method: 'DELETE' }).catch(() => null);
    setMsg(res?.ok ? { ok: true, text: 'Reset. Those orders can be billed again.' } : { ok: false, text: 'Could not reset.' });
    await onChanged();
    setBusy(false);
  }

  const nameOf = (list) => list[0].clientName || list[0].shop;
  const card = { background: '#121214', border: '1px solid #34343a', padding: 16, display: 'grid', gap: 12, marginBottom: 18 };

  return (
    <div style={card}>
      <div style={{ fontWeight: 800, color: '#f4f4f5', fontSize: 15 }}>Shipping to bill</div>
      {msg && <div style={{ padding: '10px 12px', fontSize: 13, border: '1px solid ' + (msg.ok ? 'rgba(52,211,153,0.5)' : 'rgba(248,113,113,0.5)'), color: msg.ok ? '#34d399' : '#fca5a5' }}>{msg.text}</div>}
      {[...clients].map(([clientId, list]) => (
        <div key={clientId} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 240px' }}>
            <div style={{ color: '#f4f4f5', fontSize: 14 }}><b>{dollars(list.reduce((n, o) => n + cents(o.shipping.paid), 0))}</b> · {nameOf(list)}</div>
            <div style={{ fontSize: 12, color: '#b3b3bc', marginTop: 3, lineHeight: 1.6 }}>{list.map((o) => `${o.name} $${Number(o.shipping.paid).toFixed(2)}${o.shipping.otherItems ? ' (has their own items too)' : ''}${o.cancelledAt ? ' (cancelled after shipping)' : ''}`).join(', ')}</div>
          </div>
          <button type="button" disabled={busy} onClick={() => bill(clientId, nameOf(list), list)} style={{ padding: '10px 14px', background: '#ffc800', color: '#000', border: 'none', fontWeight: 800, fontSize: 13, cursor: 'pointer' }}>{busy ? 'Working…' : 'Create invoice'}</button>
        </div>
      ))}
      {[...stuck].map(([token, list]) => (
        <div key={token} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 240px', fontSize: 13, color: '#ffc800' }}>Billing did not finish for {nameOf(list)}: {list.map((o) => o.name).join(', ')}.</div>
          <button type="button" disabled={busy} onClick={() => reset(token)} style={{ padding: '9px 12px', background: 'transparent', color: '#f4f4f5', border: '1px solid #34343a', fontWeight: 700, fontSize: 13, cursor: 'pointer' }}>Reset</button>
        </div>
      ))}
    </div>
  );
}
