'use client';
import { useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase';
import { buildVariantSkus, cleanSkuEnd, VIEWS } from '@/lib/designSku';
import './../../../components/admin.css';

// Build a POD product by hand: upload the artwork and a picture per color, type the blank's name, choose colors and sizes.
// Every color/size gets its own SKU (POD-<design number>-<color>-<size>). A client's design waits for their approval.

const PRESET_SIZES = ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', '5XL'];
const ACCEPT = 'image/png,image/jpeg,image/webp';
let nextId = 1;

// Shrinks a product photo so it uploads fast (print files are never touched).
async function shrinkImage(file, max = 1600) {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.size < 1.5 * 1024 * 1024) return file;
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * scale);
    c.height = Math.round(bmp.height * scale);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
    return blob ? new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' }) : file;
  } catch {
    return file;
  }
}

async function uploadImage(file, shrink) {
  const f = shrink ? await shrinkImage(file) : file;
  const res = await fetch('/api/designs/upload-url', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ filename: f.name }) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error || 'Could not start the upload.');
  const { error } = await createClient().storage.from('artwork').uploadToSignedUrl(j.path, j.token, f, { contentType: f.type });
  if (error) throw new Error(error.message || 'Upload failed.');
  return j.publicUrl;
}

function Picture({ url, size = 56 }) {
  return (
    <div style={{ width: size, height: size, borderRadius: 8, border: '1px solid var(--ad-line2)', background: '#fff', display: 'grid', placeItems: 'center', overflow: 'hidden', flex: 'none' }}>
      {url ? <img src={url} alt="" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} /> : <span style={{ fontSize: 11, color: '#999' }}>none</span>}
    </div>
  );
}

// One labelled picture slot: shows what was uploaded for that side, with upload, replace and remove.
function Slot({ label, url, shrink, busy, setBusy, onDone, onError, onRemove }) {
  return (
    <div style={{ display: 'grid', justifyItems: 'center', gap: 6, padding: 10, border: `1px ${url ? 'solid' : 'dashed'} var(--ad-line2, #34343a)`, borderRadius: 12 }}>
      <div style={{ fontSize: 12, fontWeight: 700 }}>{label}</div>
      <Picture url={url} size={72} />
      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', justifyContent: 'center' }}>
        <UploadButton label={url ? 'Replace' : 'Upload'} shrink={shrink} busy={busy} setBusy={setBusy} onDone={onDone} onError={onError} />
        {url ? <button type="button" className="ad-btn ad-btn--sm" aria-label={`Remove ${label}`} onClick={onRemove}>Remove</button> : null}
      </div>
    </div>
  );
}

const SLOT_GRID = { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(118px, 1fr))', gap: 10 };

// A button that picks a file, uploads it and reports the link.
function UploadButton({ label, onDone, onError, shrink, busy, setBusy }) {
  return (
    <label className="ad-btn ad-btn--sm" style={{ cursor: busy ? 'wait' : 'pointer', opacity: busy ? 0.6 : 1 }}>
      {busy ? 'Uploading…' : label}
      <input type="file" accept={ACCEPT} style={{ display: 'none' }} disabled={busy} onChange={async (e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        setBusy(true);
        try { onDone(await uploadImage(file, shrink), file); } catch (err) { onError(err.message || 'Upload failed.'); }
        setBusy(false);
      }} />
    </label>
  );
}

export default function CustomDesign({ clients, onClose, initialClient = '', initialTitle = '', initialPrint = null }) {
  const [who, setWho] = useState(initialClient);
  const [skuEnds, setSkuEnds] = useState({}); // typed SKU endings, keyed `${colorId}|${size}`
  const [title, setTitle] = useState(initialTitle);
  const [blank, setBlank] = useState('');
  const [prints, setPrints] = useState(initialPrint ? { Front: initialPrint } : {}); // print file per side: { url, name }
  const [colors, setColors] = useState([]);
  const [sizes, setSizes] = useState(['S', 'M', 'L', 'XL', '2XL', '3XL']);
  const [off, setOff] = useState({}); // combinations switched off, keyed `${colorId}|${size}`
  const [colorText, setColorText] = useState('');
  const [sizeText, setSizeText] = useState('');
  const [cost, setCost] = useState('');
  const [suggested, setSuggested] = useState('');
  const [busy, setBusy] = useState({}); // which uploads are running
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(null);
  const [itemCode, setItemCode] = useState('');

  const setBusyKey = (k) => (v) => setBusy((b) => ({ ...b, [k]: v }));
  const uploading = Object.values(busy).some(Boolean);

  const addColors = () => {
    const names = colorText.split(/[,;\n]/).map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
    if (!names.length) return;
    setColors((cur) => {
      const have = new Set(cur.map((c) => c.name.toLowerCase()));
      const add = [];
      for (const n of names) if (!have.has(n.toLowerCase())) { have.add(n.toLowerCase()); add.push({ id: nextId++, name: n, pictures: {} }); }
      return [...cur, ...add];
    });
    setColorText('');
  };
  const addSize = (s) => {
    const name = s.replace(/\s+/g, ' ').trim();
    if (!name) return;
    setSizes((cur) => (cur.some((x) => x.toLowerCase() === name.toLowerCase()) ? cur : [...cur, name]));
  };
  const toggleSize = (s) => setSizes((cur) => (cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s]));
  const patchColor = (id, patch) => setColors((cur) => cur.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  const setPicture = (id, view, url) => setColors((cur) => cur.map((c) => (c.id === id ? { ...c, pictures: { ...c.pictures, [view]: url } } : c)));
  const setPrint = (view, val) => setPrints((p) => ({ ...p, [view]: val }));
  const hasPicture = () => Object.values(prints).some(Boolean) || colors.some((c) => Object.values(c.pictures).some(Boolean));
  const flip = (id, size) => setOff((o) => ({ ...o, [`${id}|${size}`]: !o[`${id}|${size}`] }));

  const orderedSizes = useMemo(() => {
    // Keep the usual order for the standard sizes, then any custom ones in the order they were added.
    const known = PRESET_SIZES.filter((s) => sizes.includes(s));
    return [...known, ...sizes.filter((s) => !PRESET_SIZES.includes(s))];
  }, [sizes]);
  const rows = useMemo(() => colors.flatMap((c) => orderedSizes.filter((s) => !off[`${c.id}|${s}`]).map((s) => ({ key: `${c.id}|${s}`, color: c.name, size: s }))), [colors, orderedSizes, off]);
  const variants = useMemo(() => rows.map((r) => [r.color, r.size]), [rows]);
  const autoEnds = useMemo(() => (variants.length ? buildVariantSkus('######', ['Color', 'Size'], variants).map((s) => s.replace('POD-######-', '')) : []), [variants]);
  // The ending of one SKU: what was typed for it, else the item code plus color and size, else the automatic one.
  const endFor = (r, i) => cleanSkuEnd(skuEnds[r.key]) || (cleanSkuEnd(itemCode) ? cleanSkuEnd(`${itemCode}-${autoEnds[i]}`) : autoEnds[i]);

  const save = async (e) => {
    e.preventDefault();
    setError('');
    if (!title.trim()) return setError('Enter a product name.');
    if (!blank.trim()) return setError('Enter the blank (the garment name, for example "Gildan 64000").');
    if (!variants.length) return setError('Choose at least one color and size.');
    if (!hasPicture()) return setError('Add at least one product picture (a color picture or a print file).');
    const ends = rows.map(endFor);
    const repeated = ends.find((x, i) => ends.indexOf(x) !== i);
    if (repeated) return setError(`Two variants have the SKU ending ${repeated}. Give each one a different ending.`);
    setSaving(true);
    try {
      const res = await fetch('/api/designs/custom', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          forClientId: who || undefined, title, blank, cost, suggested,
          artwork: Object.fromEntries(Object.entries(prints).filter(([, f]) => f).map(([view, f]) => [view, f.url])),
          colors: colors.map((c) => ({ name: c.name, image: c.pictures.Front || null, images: c.pictures })),
          sizes: orderedSizes, variants,
          skuEnds: rows.map((r, i) => (cleanSkuEnd(skuEnds[r.key]) || cleanSkuEnd(itemCode) ? [r.color, r.size, endFor(r, i)] : null)).filter(Boolean),
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) setError(j.error || 'Could not save this product.');
      else setDone(j);
    } catch { setError('Network error. Try again.'); }
    setSaving(false);
  };

  const modal = { width: 'min(940px, calc(100% - 24px))' };

  if (done) {
    return (
      <div className="ad-overlay ad-overlay--center" onClick={() => onClose(true)}>
        <div className="ad-modal" style={modal} onClick={(e) => e.stopPropagation()}>
          <div className="ad-drawer-head"><h2>Product created</h2><button type="button" className="ad-btn ad-btn--sm" onClick={() => onClose(true)}>Close</button></div>
          <div className="ad-notice ad-notice--ok">
            {done.needsClientApproval ? `Design #${done.designNumber} was sent to ${done.forClient} for approval, with ${done.variants.length} SKUs.` : `Design #${done.designNumber} was saved to your own account, already approved with ${done.variants.length} SKUs.`}
            {done.needsClientApproval ? (done.emailed ? ' They were emailed.' : ' (They could not be emailed.)') : ''}
            {done.needsClientApproval ? ' Once they approve it in the portal, they can add it from the Add products screen in their S&A POD app.' : ''}
          </div>
          <div className="ad-tablewrap"><table className="ad-table"><thead><tr><th>SKU</th><th>Color</th><th>Size</th></tr></thead>
            <tbody>{done.variants.map((v) => <tr key={v.sku}><td style={{ fontFamily: 'monospace' }}>{v.sku}</td><td>{v.color}</td><td>{v.size}</td></tr>)}</tbody></table></div>
          <div className="ad-actions" style={{ marginTop: 18 }}><button className="ad-btn ad-btn--primary" onClick={() => onClose(true)}>Done</button></div>
        </div>
      </div>
    );
  }

  return (
    <div className="ad-overlay ad-overlay--center">
      <form className="ad-modal" style={modal} onSubmit={save}>
        <div className="ad-drawer-head"><h2>Add a product</h2><button type="button" className="ad-btn ad-btn--sm" onClick={onClose}>Close</button></div>
        {error ? <div className="ad-notice ad-notice--bad">{error}</div> : null}

        <div className="ad-form">
          <div className="ad-field"><label>For client</label>
            <select className="ad-select" value={who} onChange={(e) => setWho(e.target.value)}>
              <option value="">S&amp;A (my own account)</option>
              {clients.map((c) => <option key={c.id} value={c.id}>{c.business_name || c.contact_name || c.email}</option>)}
            </select>
          </div>
          <div className="ad-field"><label>Product name</label><input className="ad-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Eagles Spirit Tee" /></div>
          <div className="ad-field"><label>Blank (the garment)</label><input className="ad-input" value={blank} onChange={(e) => setBlank(e.target.value)} placeholder="Gildan 64000 Softstyle" /></div>
        </div>

        <div className="ad-section-title" style={{ marginTop: 22 }}>Print files <span className="ad-muted" style={{ fontWeight: 400 }}>(the artwork you print; optional now, add them before you print)</span></div>
        <div style={SLOT_GRID}>
          {VIEWS.map((view) => (
            <Slot key={view} label={view} url={prints[view]?.url} busy={!!busy[view]} setBusy={setBusyKey(view)} onError={setError}
              onDone={(url, file) => setPrint(view, { url, name: file.name })} onRemove={() => setPrint(view, null)} />
          ))}
        </div>

        <div className="ad-section-title" style={{ marginTop: 22 }}>Colors and product pictures</div>
        <p className="ad-muted" style={{ margin: '0 0 10px', fontSize: 13 }}>Type a color (or paste several separated by commas), then add its pictures with your design on it. They show when a shopper picks that color.</p>
        <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
          <input className="ad-input" style={{ flex: 1 }} value={colorText} onChange={(e) => setColorText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addColors(); } }} placeholder="Black, Navy, Sport Grey" />
          <button type="button" className="ad-btn" onClick={addColors}>Add colors</button>
        </div>
        {colors.length === 0 ? <div className="ad-muted" style={{ fontSize: 13 }}>No colors yet. Add a color to get its Front, Back and side picture slots.</div> : (
          <div style={{ display: 'grid', gap: 16 }}>
            {colors.map((c) => (
              <div key={c.id} style={{ display: 'grid', gap: 8 }}>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                  <input className="ad-input" aria-label="Color name" style={{ flex: '0 1 260px' }} value={c.name} onChange={(e) => patchColor(c.id, { name: e.target.value })} />
                  <button type="button" className="ad-btn ad-btn--sm ad-btn--danger" onClick={() => setColors((cur) => cur.filter((x) => x.id !== c.id))}>Delete color</button>
                </div>
                <div style={SLOT_GRID}>
                  {VIEWS.map((view) => (
                    <Slot key={view} label={`${view}`} url={c.pictures[view]} shrink busy={!!busy[`c${c.id}${view}`]} setBusy={setBusyKey(`c${c.id}${view}`)} onError={setError}
                      onDone={(url) => setPicture(c.id, view, url)} onRemove={() => setPicture(c.id, view, null)} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="ad-section-title" style={{ marginTop: 22 }}>Sizes</div>
        <div className="ad-chips" style={{ marginBottom: 10 }}>
          {[...PRESET_SIZES, ...sizes.filter((s) => !PRESET_SIZES.includes(s))].map((s) => (
            <button type="button" key={s} className={`ad-chipbtn${sizes.includes(s) ? ' on' : ''}`} onClick={() => toggleSize(s)}>{s}</button>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 8, maxWidth: 360 }}>
          <input className="ad-input" style={{ flex: 1 }} value={sizeText} onChange={(e) => setSizeText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addSize(sizeText); setSizeText(''); } }} placeholder="Other size, e.g. Youth M" />
          <button type="button" className="ad-btn" onClick={() => { addSize(sizeText); setSizeText(''); }}>Add size</button>
        </div>

        {colors.length > 0 && orderedSizes.length > 0 ? (
          <>
            <div className="ad-section-title" style={{ marginTop: 22 }}>Variants <span className="ad-muted" style={{ fontWeight: 400 }}>({variants.length}) — untick any color and size that does not exist</span></div>
            <div className="ad-tablewrap"><table className="ad-table">
              <thead><tr><th>Color</th>{orderedSizes.map((s) => <th key={s} style={{ textAlign: 'center' }}>{s}</th>)}</tr></thead>
              <tbody>{colors.map((c) => (
                <tr key={c.id}><td>{c.name || '—'}</td>{orderedSizes.map((s) => (
                  <td key={s} style={{ textAlign: 'center' }}><input type="checkbox" checked={!off[`${c.id}|${s}`]} onChange={() => flip(c.id, s)} /></td>
                ))}</tr>
              ))}</tbody>
            </table></div>
          </>
        ) : null}

        <div className="ad-section-title" style={{ marginTop: 22 }}>Price</div>
        <div className="ad-form" style={{ maxWidth: 520 }}>
          <div className="ad-field"><label>Client pays you, per piece</label><input className="ad-input" inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="12.50" /></div>
          <div className="ad-field"><label>Suggested retail price</label><input className="ad-input" inputMode="decimal" value={suggested} onChange={(e) => setSuggested(e.target.value)} placeholder="24.99" /></div>
        </div>

        {rows.length > 0 ? (
          <>
            <div className="ad-section-title" style={{ marginTop: 22 }}>SKUs <span className="ad-muted" style={{ fontWeight: 400 }}>— edit any ending. The POD number at the start is added on save and is how orders reach you.</span></div>
            <div className="ad-field" style={{ maxWidth: 320, marginBottom: 10 }}><label>Your item code (optional, starts every SKU ending)</label><input className="ad-input" value={itemCode} onChange={(e) => setItemCode(e.target.value)} placeholder="GMD-TEE" /></div>
            <div className="ad-tablewrap" style={{ maxHeight: 260, overflowY: 'auto' }}><table className="ad-table"><thead><tr><th>Color</th><th>Size</th><th>SKU</th></tr></thead>
              <tbody>{rows.map((r, i) => (
                <tr key={r.key}><td>{r.color}</td><td>{r.size}</td>
                  <td><div style={{ display: 'flex', gap: 6, alignItems: 'center' }}><span style={{ fontFamily: 'monospace', whiteSpace: 'nowrap' }}>POD-######-</span>
                    <input className="ad-input" aria-label={`SKU ending for ${r.color} ${r.size}`} style={{ fontFamily: 'monospace', minWidth: 160, flex: 1 }} value={skuEnds[r.key] ?? ''} placeholder={endFor({ ...r, key: '' }, i)} onChange={(e) => setSkuEnds((m) => ({ ...m, [r.key]: e.target.value.toUpperCase() }))} /></div></td></tr>
              ))}</tbody></table></div>
          </>
        ) : null}

        <div className="ad-actions" style={{ marginTop: 26 }}>
          <button className="ad-btn ad-btn--primary" disabled={saving || uploading}>{saving ? 'Saving…' : uploading ? 'Waiting for uploads…' : `Create product${variants.length ? ` (${variants.length} variants)` : ''}`}</button>
          <button type="button" className="ad-btn" onClick={onClose} disabled={saving}>Cancel</button>
        </div>
      </form>
    </div>
  );
}
