'use client';
import { useEffect, useState } from 'react';
import { podCost } from '@/lib/podPricing';

const FIELDS = [['base_cost', 'Blank cost'], ['print_cost', 'Print cost'], ['shipping_cost', 'Shipping'], ['suggested_price', 'Suggested retail']];

// Floats over the full-screen studio. Admins can set the POD price for the product being designed;
// clients only see a note when no price has been set yet.
export default function StudioPrice({ productId, title, price }) {
  const [admin, setAdmin] = useState(false);
  const [row, setRow] = useState({});
  const [cost, setCost] = useState(price || 0);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch(`/api/admin/pricing?productId=${encodeURIComponent(productId)}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d) { setAdmin(true); setRow(d.row || {}); setCost(podCost(d.row)); } })
      .catch(() => {});
  }, [productId]);

  async function save(e) {
    e.preventDefault(); setBusy(true); setError('');
    const body = { productId, title };
    FIELDS.forEach(([k]) => { body[k] = row[k] ?? ''; });
    try {
      const res = await fetch('/api/admin/pricing', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error || 'Could not save the price.');
      const next = podCost(row);
      setCost(next);
      setOpen(false);
      window.dispatchEvent(new CustomEvent('sa-portal-price', { detail: { amount: next } }));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (!admin && cost > 0) return null;
  const chip = { background: '#ffc800', color: '#111', border: 'none', borderRadius: 999, padding: '8px 16px', font: '700 13px var(--font-dm, system-ui), system-ui, sans-serif', boxShadow: '0 4px 14px rgba(0,0,0,0.35)', cursor: admin ? 'pointer' : 'default', whiteSpace: 'nowrap' };

  return (
    <div className="studio-price">
      <style>{`.studio-price{position:fixed;z-index:1000000;top:13px;left:50%;transform:translateX(-50%)}
.studio-price form{left:50%;transform:translateX(-50%)}
@media (max-width:760px){.studio-price{top:62px;left:auto;right:10px;transform:none}.studio-price form{left:auto;right:0;transform:none}}`}</style>
      {admin
        ? <button type="button" style={chip} onClick={() => setOpen((o) => !o)}>{cost > 0 ? `POD price $${cost.toFixed(2)} · Change` : 'Set POD price'}</button>
        : <span style={chip}>POD pricing coming soon</span>}
      {admin && open && (
        <form onSubmit={save} style={{ position: 'absolute', top: '100%', width: 270, marginTop: 8, background: '#141416', color: '#f4f4f5', border: '1px solid #34343a', borderRadius: 14, padding: 16, display: 'grid', gap: 10, font: '13px var(--font-dm, system-ui), system-ui, sans-serif', boxShadow: '0 18px 50px rgba(0,0,0,0.55)' }}>
          <b style={{ fontSize: 14 }}>POD price for this product</b>
          {FIELDS.map(([k, label]) => (
            <label key={k} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <span>{label}</span>
              <input type="number" min="0" step="0.01" placeholder="0.00" value={row[k] ?? ''} onChange={(e) => setRow((r) => ({ ...r, [k]: e.target.value }))} style={{ width: 96, padding: '7px 8px', background: '#070708', color: '#f4f4f5', border: '1px solid #34343a', borderRadius: 8, font: 'inherit' }} />
            </label>
          ))}
          <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid #2a2a30', paddingTop: 10 }}><span>Client pays per item</span><b style={{ color: '#ffc800' }}>${podCost(row).toFixed(2)}</b></div>
          {error && <div style={{ color: '#fca5a5' }}>{error}</div>}
          <button type="submit" disabled={busy} style={{ ...chip, borderRadius: 10, boxShadow: 'none', cursor: 'pointer' }}>{busy ? 'Saving…' : 'Save price'}</button>
          <small style={{ color: '#9a9aa3', lineHeight: 1.5 }}>Applies to this product for all POD clients. Your online store prices are not changed.</small>
        </form>
      )}
    </div>
  );
}
