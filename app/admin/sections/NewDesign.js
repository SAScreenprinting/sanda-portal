'use client';
import { useEffect, useState } from 'react';
import './../../../components/admin.css';
import CustomDesign from './CustomDesign';

// Two ways to make a design for a client (or for S&A itself). Either way a client's design waits for their approval, with its
// SKUs, so they can add it to their store.
export default function NewDesign() {
  const [clients, setClients] = useState([]);
  const [who, setWho] = useState('');
  const [building, setBuilding] = useState(false);
  useEffect(() => {
    fetch('/api/profiles/list', { cache: 'no-store' }).then((r) => r.json()).then((d) => setClients(d.profiles || [])).catch(() => {});
  }, []);
  return (
    <div className="ad" style={{ padding: 0, maxWidth: 'none', marginBottom: 18, display: 'grid', gap: 12 }}>
      <div className="ad-card ad-card-pad" style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 260px' }}>
          <div className="ad-strong">Add a product (no Design Studio)</div>
          <div className="ad-muted" style={{ fontSize: 13, marginTop: 2 }}>Upload your product pictures, type the blank&apos;s name, and set the colors, sizes, price and SKUs.</div>
        </div>
        <button className="ad-btn ad-btn--primary" onClick={() => setBuilding(true)}>Add product</button>
      </div>
      <div className="ad-card ad-card-pad" style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 260px' }}>
          <div className="ad-strong">Design on a catalog product</div>
          <div className="ad-muted" style={{ fontSize: 13, marginTop: 2 }}>Make it in the Design Studio on one of the catalog products. The client gets an email and approves it before adding it to their store.</div>
        </div>
        <select className="ad-select" value={who} onChange={(e) => setWho(e.target.value)}>
          <option value="">Choose a client…</option>
          {clients.map((c) => <option key={c.id} value={c.id}>{c.business_name || c.contact_name || c.email}</option>)}
        </select>
        <button className="ad-btn" disabled={!who} onClick={() => { window.location.href = `/studio?client=${encodeURIComponent(who)}`; }}>Open Design Studio</button>
      </div>
      {building ? <CustomDesign clients={clients} onClose={(created) => { setBuilding(false); if (created) window.location.reload(); }} /> : null}
    </div>
  );
}
