'use client';
import { useState } from 'react';
import { CLIENT_REVIEW } from '@/lib/designApproval';

const money = (n) => `$${Number(n).toFixed(2)}`;

// Shown to the client on a design S&A made for them: what they are approving, and the Approve / Request changes buttons.
export default function DesignApproval({ design, onChanged }) {
  const p = design.product || {};
  const c = p.custom;
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (p.status !== CLIENT_REVIEW) return null;

  async function answer(action) {
    setBusy(true); setError('');
    try {
      const res = await fetch(`/api/designs/${design.id}/respond`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, note }) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) setError(out.error || 'Something went wrong. Please try again.');
      else onChanged(out.product);
    } catch { setError('Network error. Please try again.'); }
    setBusy(false);
  }

  const colors = c?.colors || [];
  const sizes = [...new Set((c?.variants || []).map((v) => v[1]))];
  return (
    <div className="sp-card sp-in" style={{ marginBottom: 14, borderColor: '#ffc800' }}>
      <div className="sp-panel-head"><h2>{p.revision > 1 ? 'S&A updated this design' : 'This design needs your approval'}</h2></div>
      <div className="sp-pad">
        {p.revisionNote ? <div className="sp-msg" style={{ marginBottom: 12 }}><b>What changed:</b> {p.revisionNote}</div> : null}
        <p style={{ margin: '0 0 14px', color: 'var(--muted)', fontSize: 14, lineHeight: 1.6 }}>S&amp;A made this for you. Check the pictures and details, then approve it or tell us what to change. It can&apos;t be added to your store until you approve it.</p>
        {c && (
          <>
            <dl className="sp-kv" style={{ margin: '0 0 14px' }}>
              <div><span className="k">Garment</span><span style={{ textAlign: 'right' }}>{c.blank}</span></div>
              <div><span className="k">Colors</span><span style={{ textAlign: 'right' }}>{colors.map((x) => x.name).join(', ')}</span></div>
              <div><span className="k">Sizes</span><span style={{ textAlign: 'right' }}>{sizes.join(', ')}</span></div>
              {c.cost != null && <div><span className="k">Your cost per piece</span><span style={{ color: 'var(--y)', fontWeight: 700 }}>{money(c.cost)}</span></div>}
              {c.suggested != null && <div><span className="k">Suggested retail price</span><span>{money(c.suggested)}</span></div>}
            </dl>
            {colors.map((x) => {
              const pictures = [['Front', x.image], ...Object.entries(x.images || {})].filter(([, url]) => url);
              if (!pictures.length) return null;
              return (
                <div key={x.name} style={{ marginBottom: 12 }}>
                  <div style={{ fontWeight: 700, fontSize: 13.5, marginBottom: 6 }}>{x.name}</div>
                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                    {pictures.map(([view, url]) => (
                      <a key={view} href={url} target="_blank" rel="noopener noreferrer" style={{ width: 120, textAlign: 'center', fontSize: 12, color: 'var(--muted)', textDecoration: 'none' }}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={url} alt={`${x.name} ${view}`} style={{ width: 120, height: 120, objectFit: 'contain', background: '#fff', display: 'block', marginBottom: 4 }} />
                        {view}
                      </a>
                    ))}
                  </div>
                </div>
              );
            })}
          </>
        )}
        {error && <div className="sp-msg err" style={{ marginBottom: 12 }}>{error}</div>}
        {asking ? (
          <div>
            <div className="sp-field"><label>What should we change?</label><textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Make the logo smaller and add a navy color" /></div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <button type="button" className="sp-btn" disabled={busy || !note.trim()} onClick={() => answer('changes')}>{busy ? 'Sending…' : 'Send to S&A'}</button>
              <button type="button" className="sp-btn sp-btn--ghost" disabled={busy} onClick={() => setAsking(false)}>Cancel</button>
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button type="button" className="sp-btn" disabled={busy} onClick={() => answer('approve')}>{busy ? 'Saving…' : 'Approve design'}</button>
            <button type="button" className="sp-btn sp-btn--ghost" disabled={busy} onClick={() => setAsking(true)}>Request changes</button>
          </div>
        )}
      </div>
    </div>
  );
}
