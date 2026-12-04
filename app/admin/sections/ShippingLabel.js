'use client';
import { useState } from 'react';

// Shipping label for one S&A POD order: package weight and size, cheapest rates first, buy, print.
const SIZES = [
  { key: 'small', label: 'Small mailer (10 x 13 x 1)', length: 13, width: 10, height: 1 },
  { key: 'large', label: 'Large mailer (14 x 19 x 3)', length: 19, width: 14, height: 3 },
  { key: 'box', label: 'Box (12 x 12 x 8)', length: 12, width: 12, height: 8 },
  { key: 'custom', label: 'Other size' },
];

// A starting guess from what was ordered; weigh the package and correct it.
function guessOunces(items) {
  const each = (t) => (/hood|sweatshirt|crewneck|jacket/i.test(t) ? 20 : /\b(hat|cap|beanie)\b/i.test(t) ? 5 : /tee|shirt|tank/i.test(t) ? 7 : 10);
  const total = (items || []).reduce((n, i) => n + (Number(i.quantity) || 1) * each(`${i.title} ${i.design?.productTitle || ''} ${i.design?.blank || ''}`), 0);
  return (total || 10) + 2;
}

// What the buyer paid the client for shipping, and which rate fits inside it.
const cents = (v) => Math.round(Number(v || 0) * 100) || 0;
const dollars = (c) => `$${(c / 100).toFixed(2)}`;
const RUSH = /express|expedit|priority|overnight|next.?day|\b[12].?day|two.?day|rush/i;

// The pick: the cheapest rate; if the buyer paid for speed, the fastest rate that still fits what they paid.
export function pickRate(rates, paid, method) {
  if (!rates?.length) return null;
  if (paid == null || !RUSH.test(method || '')) return rates[0];
  const fits = rates.filter((r) => cents(r.rate) <= cents(paid));
  return [...fits].sort((a, b) => (a.days ?? 99) - (b.days ?? 99) || cents(a.rate) - cents(b.rate))[0] || rates[0];
}

const field = { padding: '10px', background: '#070708', border: '1px solid #34343a', color: '#f4f4f5', fontSize: 14, borderRadius: 10, minWidth: 0 };
const main = { padding: '12px', background: '#ffc800', color: '#000', border: 'none', fontWeight: 800, fontSize: 14, cursor: 'pointer' };
const quiet = { padding: '10px 12px', background: 'transparent', color: '#f4f4f5', border: '1px solid #34343a', fontWeight: 700, fontSize: 13, cursor: 'pointer' };
const small = { fontSize: 12, color: '#b3b3bc', lineHeight: 1.5 };

export default function ShippingLabel({ order, ready, onChanged, onTracking }) {
  const [ounces, setOunces] = useState(() => String(guessOunces(order.items)));
  const [size, setSize] = useState(() => (guessOunces(order.items) > 16 ? 'large' : 'small'));
  const [custom, setCustom] = useState({ length: '', width: '', height: '' });
  const [rates, setRates] = useState(null);
  const [test, setTest] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  const label = order.label || {};
  const closed = order.status === 'shipped' || order.status === 'cancelled';
  const paid = order.shipping?.paid ?? null;
  const method = order.shipping?.method || '';
  const best = pickRate(rates, paid, method);
  const anyFits = paid != null && (rates || []).some((r) => cents(r.rate) <= cents(paid));
  // how a price compares with what the buyer paid
  const versus = (price) => { const d = cents(paid) - cents(price); return d < 0 ? `${dollars(-d)} over what they paid` : d === 0 ? 'exactly what they paid' : `${dollars(d)} under what they paid`; };

  async function act(body) {
    setBusy(true); setMsg(null);
    try {
      const res = await fetch(`/api/pod-orders/${order.id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const out = await res.json().catch(() => ({}));
      setMsg({ ok: res.ok, text: out.error || out.ok || (out.problems || []).join(' ') || '' });
      return { ok: res.ok, out };
    } catch {
      setMsg({ ok: false, text: 'Network problem. Reopen the order before trying again.' });
      return { ok: false, out: {} };
    } finally {
      setBusy(false);
    }
  }

  async function reload() {
    const orders = await onChanged();
    const now = (orders || []).find((o) => o.id === order.id);
    if (now) onTracking(now.trackingCarrier || 'USPS', now.trackingNumber || '');
  }

  async function getRates() {
    setRates(null);
    const dims = size === 'custom' ? custom : SIZES.find((s) => s.key === size);
    const { ok, out } = await act({ intent: 'rates', parcel: { weight: ounces, length: dims.length, width: dims.width, height: dims.height } });
    if (ok) { setRates(out.rates || []); setTest(!!out.test); }
  }

  async function buy(r) {
    const cost = `$${Number(r.rate).toFixed(2)}`;
    const over = paid != null && cents(r.rate) > cents(paid) ? ` That is ${dollars(cents(r.rate) - cents(paid))} more than the customer paid for shipping.` : '';
    if (!window.confirm(test ? `Make a TEST label (${r.carrier} ${r.service}, ${cost})? Nothing is charged and it cannot be mailed.${over}` : `Buy ${r.carrier} ${r.service} for ${cost}? This charges your shipping account.${over}`)) return;
    await act({ intent: 'buy_label', rateId: r.id });
    setRates(null);
    await reload();
  }

  async function refund() {
    if (!window.confirm('Cancel this label and ask for the postage back? Do not use the label afterwards.')) return;
    const { ok } = await act({ intent: 'refund_label' });
    if (ok) await reload();
  }

  let body;
  const cancelled = order.status === 'cancelled';
  if (label.status === 'bought') {
    body = (
      <>
        {cancelled && <div style={{ fontSize: 13, color: '#fca5a5', fontWeight: 700 }}>This order was cancelled. Cancel this label to ask for the postage back, and do not mail it.</div>}
        <div style={{ fontSize: 14, color: '#e4e4e7' }}>{label.service} · <b>${Number(label.cost || 0).toFixed(2)}</b><br />{order.trackingNumber}</div>
        {paid != null && !cancelled && <div style={small}>This label is {versus(label.cost)}.</div>}
        {label.test && <div style={{ fontSize: 13, color: '#ffc800', fontWeight: 700 }}>Test label. It is not real postage, so do not mail it.</div>}
        {!cancelled && <a href={label.url} target="_blank" rel="noopener noreferrer" style={{ ...main, textAlign: 'center', textDecoration: 'none' }}>Print label (4x6)</a>}
        {order.status !== 'shipped' && <button type="button" disabled={busy} onClick={refund} style={cancelled ? main : quiet}>Cancel label</button>}
        {!closed && <div style={small}>Print it, pack the order, then press Mark shipped below. The tracking number is already filled in.</div>}
      </>
    );
  } else if (label.status === 'buying' && order.status !== 'shipped') {
    body = (
      <>
        <div style={{ fontSize: 13, color: '#ffc800' }}>A label purchase did not finish. Check it before buying again.</div>
        <button type="button" disabled={busy} onClick={async () => { await act({ intent: 'check_label' }); await reload(); }} style={main}>Check label</button>
      </>
    );
  } else if (closed) {
    // nothing to buy: a cancelled order only shows this after a label action, to keep its message on screen
    if (cancelled ? !msg : paid == null) return null;
    body = null;
  } else if (!ready) {
    body = <div style={small}>Buying labels here is not set up yet. You can still type a tracking number below.</div>;
  } else {
    body = (
      <>
        <div style={{ display: 'grid', gridTemplateColumns: '110px 1fr', gap: 8 }}>
          <label style={small}>Weight (oz)<input type="number" min="1" step="0.1" value={ounces} onChange={(e) => { setOunces(e.target.value); setRates(null); }} style={{ ...field, width: '100%', boxSizing: 'border-box' }} /></label>
          <label style={small}>Package<select value={size} onChange={(e) => { setSize(e.target.value); setRates(null); }} style={{ ...field, width: '100%', boxSizing: 'border-box' }}>{SIZES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select></label>
        </div>
        {size === 'custom' && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
            {['length', 'width', 'height'].map((k) => <input key={k} type="number" min="0.1" step="0.1" aria-label={`Package ${k} in inches`} placeholder={`${k} (in)`} value={custom[k]} onChange={(e) => { setCustom((c) => ({ ...c, [k]: e.target.value })); setRates(null); }} style={field} />)}
          </div>
        )}
        <div style={small}>The weight is a guess from the items. Weigh the packed order and correct it.</div>
        <button type="button" disabled={busy} onClick={getRates} style={rates ? quiet : main}>{busy ? 'Working…' : 'Get rates'}</button>
        {rates && test && <div style={{ fontSize: 13, color: '#ffc800', fontWeight: 700 }}>Test mode: sample rates and labels only.</div>}
        {rates && rates.length > 0 && paid != null && !anyFits && <div style={{ fontSize: 13, color: '#fca5a5', fontWeight: 700 }}>No option is {dollars(cents(paid))} or less. The cheapest is {dollars(cents(rates[0].rate) - cents(paid))} over.</div>}
        {rates && rates.map((r, i) => (
          <div key={r.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '10px 12px', border: '1px solid ' + (r === best ? '#ffc800' : '#34343a') }}>
            <div style={{ fontSize: 13, color: '#f4f4f5' }}>
              <b>${Number(r.rate).toFixed(2)}</b> · {r.carrier} {r.service}
              <div style={small}>{r === best ? 'Best choice. ' : ''}{i === 0 ? 'Cheapest. ' : ''}{r.days ? `About ${r.days} day${r.days === 1 ? '' : 's'}` : 'Delivery time not given'}</div>
              {paid != null && <div style={{ ...small, color: cents(r.rate) <= cents(paid) ? '#34d399' : '#fca5a5' }}>{versus(r.rate)}</div>}
            </div>
            <button type="button" disabled={busy} onClick={() => buy(r)} style={r === best ? { ...main, padding: '9px 14px', fontSize: 13 } : quiet}>Buy</button>
          </div>
        ))}
      </>
    );
  }

  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <div style={{ fontWeight: 700, color: '#f4f4f5', fontSize: 14 }}>Shipping label</div>
      <div style={{ padding: '10px 12px', border: '1px solid #34343a', fontSize: 13, color: '#f4f4f5', lineHeight: 1.6 }}>
        {paid == null ? 'What the customer paid for shipping was not recorded on this order.' : <>Customer paid <b>{dollars(cents(paid))}</b> for shipping{method ? ` (${method})` : ''}.</>}
        {paid != null && cents(paid) === 0 && <div style={{ color: '#ffc800' }}>Nothing was charged for shipping, so there is nothing to bill and any label is your cost.</div>}
        {paid != null && order.shipping?.otherItems && <div style={{ color: '#ffc800' }}>This order also has items you do not print. The amount covers the whole order.</div>}
        {order.shipping?.invoice && !order.shipping.invoice.startsWith('pending:') && <div style={small}>Billed on {order.shipping.invoice}.</div>}
      </div>
      {msg?.text ? <div style={{ padding: '10px 12px', fontSize: 13, border: '1px solid ' + (msg.ok ? 'rgba(52,211,153,0.5)' : 'rgba(248,113,113,0.5)'), color: msg.ok ? '#34d399' : '#fca5a5' }}>{msg.text}</div> : null}
      {body}
    </div>
  );
}
