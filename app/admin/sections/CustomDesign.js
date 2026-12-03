'use client';
import { useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase';
import { buildVariantSkus, cleanSkuEnd, skusForDesign, VIEWS } from '@/lib/designSku';
import { picturesOf } from '@/lib/customDesign';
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

const blankColor = () => ({ id: nextId++, name: '', pictures: {} });
const isEmptyColor = (c) => !c.name.trim() && !Object.values(c.pictures).some(Boolean);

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

// What the form starts with when it is editing an existing product
function startFrom(design) {
  const p = design?.product;
  const c = p?.custom;
  if (!c) return null;
  const colors = (c.colors || []).map((x) => ({ id: nextId++, name: x.name, pictures: picturesOf(x) }));
  const has = new Set((c.variants || []).map(([color, size]) => `${color}|${size}`));
  const prefix = `POD-${p.designNumber}-`;
  const skus = skusForDesign(p.designNumber, ['Color', 'Size'], c.variants, c);
  const ends = {};
  const off = {};
  for (const col of colors) for (const size of c.sizes || []) {
    if (!has.has(`${col.name}|${size}`)) off[`${col.id}|${size}`] = true;
  }
  c.variants.forEach(([color, size], i) => {
    const col = colors.find((x) => x.name === color);
    if (col) ends[`${col.id}|${size}`] = skus[i].slice(prefix.length);
  });
  return {
    title: p.productTitle || '', blank: c.blank || '', colors, sizes: c.sizes || [], off, ends,
    cost: c.cost ?? '', suggested: c.suggested ?? '',
    prints: Object.fromEntries((design.decorations?.printFiles || []).map((f) => [f.viewName, { url: f.url, name: f.viewName }])),
  };
}

export default function CustomDesign({ clients, onClose, initialClient = '', initialTitle = '', initialPrint = null, design = null }) {
  const [start] = useState(() => startFrom(design));
  const [changeNote, setChangeNote] = useState('');
  const forClient = design && !design.client?.is_admin;
  const [who, setWho] = useState(initialClient);
  const [skuEnds, setSkuEnds] = useState(start?.ends || {}); // typed SKU endings, keyed `${colorId}|${size}`
  const [title, setTitle] = useState(start?.title ?? initialTitle);
  const [blank, setBlank] = useState(start?.blank || '');
  const [prints, setPrints] = useState(start?.prints || (initialPrint ? { Front: initialPrint } : {})); // print file per side: { url, name }
  const [colors, setColors] = useState(() => start?.colors || [blankColor()]); // the first color's picture slots are open from the start
  const [sizes, setSizes] = useState(start?.sizes || ['S', 'M', 'L', 'XL', '2XL', '3XL']);
  const [off, setOff] = useState(start?.off || {}); // combinations switched off, keyed `${colorId}|${size}`
  const [colorText, setColorText] = useState('');
  const [sizeText, setSizeText] = useState('');
  const [cost, setCost] = useState(start?.cost ?? '');
  const [suggested, setSuggested] = useState(start?.suggested ?? '');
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
    setColors((now) => {
      const cur = now.filter((c) => !isEmptyColor(c));
      const have = new Set(cur.map((c) => c.name.trim().toLowerCase()));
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
  const named = useMemo(() => colors.filter((c) => c.name.trim()), [colors]);
  const rows = useMemo(() => named.flatMap((c) => orderedSizes.filter((s) => !off[`${c.id}|${s}`]).map((s) => ({ key: `${c.id}|${s}`, color: c.name.trim(), size: s }))), [named, orderedSizes, off]);
  const variants = useMemo(() => rows.map((r) => [r.color, r.size]), [rows]);
  const autoEnds = useMemo(() => (variants.length ? buildVariantSkus('######', ['Color', 'Size'], variants).map((s) => s.replace('POD-######-', '')) : []), [variants]);
  // The ending of each SKU: what was typed for it, else the item code plus color and size, else the automatic one.
  // An automatic ending never repeats one that is already taken (a new color on an edited product, say).
  const ends = useMemo(() => {
    const typed = rows.map((r) => cleanSkuEnd(skuEnds[r.key]));
    const taken = new Set(typed.filter(Boolean));
    return rows.map((r, i) => {
      if (typed[i]) return typed[i];
      const base = cleanSkuEnd(itemCode) ? cleanSkuEnd(`${itemCode}-${autoEnds[i]}`) : autoEnds[i];
      let end = base;
      for (let n = 2; taken.has(end); n++) end = `${base}-${n}`;
      taken.add(end);
      return end;
    });
  }, [rows, skuEnds, itemCode, autoEnds]);

  const save = async (e) => {
    e.preventDefault();
    setError('');
    if (!title.trim()) return setError('Enter a product name.');
    if (!blank.trim()) return setError('Enter the blank (the garment name, for example "Gildan 64000").');
    if (colors.some((c) => !c.name.trim() && !isEmptyColor(c))) return setError('Type the color name for the pictures you added.');
    if (!variants.length) return setError('Type at least one color name and choose a size.');
    if (!hasPicture()) return setError('Add at least one product picture (a color picture or a print file).');
    const repeated = ends.find((x, i) => ends.indexOf(x) !== i);
    if (repeated) return setError(`Two variants have the SKU ending ${repeated}. Give each one a different ending.`);
    setSaving(true);
    try {
      const res = await fetch(design ? `/api/designs/${design.id}/revise` : '/api/designs/custom', {
        method: design ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          forClientId: design ? undefined : who || undefined, changeNote: design ? changeNote : undefined, title, blank, cost, suggested,
          artwork: Object.fromEntries(Object.entries(prints).filter(([, f]) => f).map(([view, f]) => [view, f.url])),
          colors: named.map((c) => ({ name: c.name, image: c.pictures.Front || null, images: c.pictures })),
          sizes: orderedSizes, variants,
          skuEnds: rows.map((r, i) => [r.color, r.size, ends[i]]),
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) setError(j.error || 'Could not save this product.');
      else setDone(j);
    } catch { setError('Network error. Try again.'); }
    setSaving(false);
  };

  const modal = { width: 'min(940px, calc(100% - 24px))' };

  if (done && design) {
    return (
      <div className="ad-overlay ad-overlay--center" onClick={() => onClose(true)}>
        <div className="ad-modal" style={modal} onClick={(e) => e.stopPropagation()}>
          <div className="ad-drawer-head"><h2>Changes saved</h2><button type="button" className="ad-btn ad-btn--sm" onClick={() => onClose(true)}>Close</button></div>
          <div className="ad-notice ad-notice--ok">
            {done.needsClientApproval ? `Design #${done.designNumber} was sent to ${done.sentTo} to approve.${done.emailed ? ' They were emailed.' : ' (They could not be emailed.)'}` : `Design #${done.designNumber} was updated.`}
          </div>
          {done.published > 0 ? <div className="ad-notice ad-notice--bad">This design was already added to a store. That store product does not change by itself: after approval, update its pictures there or add the design again.</div> : null}
          <div className="ad-actions" style={{ marginTop: 18 }}><button className="ad-btn ad-btn--primary" onClick={() => onClose(true)}>Done</button></div>
        </div>
      </div>
    );
  }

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
        <div className="ad-drawer-head"><h2>{design ? `Edit ${design.name}` : 'Add a product'}</h2><button type="button" className="ad-btn ad-btn--sm" onClick={onClose}>Close</button></div>
        {design?.product?.clientNote ? <div className="ad-notice"><strong>Client asked for:</strong> {design.product.clientNote}</div> : null}
        {error ? <div className="ad-notice ad-notice--bad">{error}</div> : null}

        <div className="ad-form">
          <div className="ad-field"><label>For client</label>
            {design ? <input className="ad-input" value={design.client?.business_name || design.client?.contact_name || design.client?.email || 'Client'} readOnly /> : (
              <select className="ad-select" value={who} onChange={(e) => setWho(e.target.value)}>
                <option value="">S&amp;A (my own account)</option>
                {clients.map((c) => <option key={c.id} value={c.id}>{c.business_name || c.contact_name || c.email}</option>)}
              </select>
            )}
          </div>
          <div className="ad-field"><label>Product name</label><input className="ad-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Eagles Spirit Tee" /></div>
          <div className="ad-field"><label>Blank (the garment)</label><input className="ad-input" value={blank} onChange={(e) => setBlank(e.target.value)} placeholder="Gildan 64000 Softstyle" /></div>
        </div>

        <div className="ad-section-title" style={{ marginTop: 22 }}>Product pictures, by color</div>
        <p className="ad-muted" style={{ margin: '0 0 10px', fontSize: 13 }}>Upload photos of the product in each color, with the design on it. Shoppers see that color&apos;s photos when they pick it.</p>
        <div style={{ display: 'grid', gap: 12 }}>
          {colors.map((c, n) => (
            <div key={c.id} style={{ display: 'grid', gap: 10, padding: 12, border: '1px solid var(--ad-line2, #34343a)', borderRadius: 12 }}>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                <input className="ad-input" aria-label={`Name of color ${n + 1}`} style={{ flex: '0 1 280px' }} value={c.name} onChange={(e) => patchColor(c.id, { name: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} placeholder="Color name, e.g. Black" />
                {colors.length > 1 ? <button type="button" className="ad-btn ad-btn--sm ad-btn--danger" onClick={() => setColors((cur) => cur.filter((x) => x.id !== c.id))}>Delete color</button> : null}
              </div>
              <div style={SLOT_GRID}>
                {VIEWS.map((view) => (
                  <Slot key={view} label={view} url={c.pictures[view]} shrink busy={!!busy[`c${c.id}${view}`]} setBusy={setBusyKey(`c${c.id}${view}`)} onError={setError}
                    onDone={(url) => setPicture(c.id, view, url)} onRemove={() => setPicture(c.id, view, null)} />
                ))}
              </div>
            </div>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          <button type="button" className="ad-btn" onClick={() => setColors((cur) => [...cur, blankColor()])}>+ Add another color</button>
          <span className="ad-muted" style={{ fontSize: 13 }}>or add several at once:</span>
          <input className="ad-input" aria-label="Add several colors" style={{ flex: '1 1 200px' }} value={colorText} onChange={(e) => setColorText(e.target.value)} onBlur={addColors} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addColors(); } }} placeholder="Navy, Red, Sport Grey" />
        </div>

        <div className="ad-section-title" style={{ marginTop: 22 }}>Print files <span className="ad-muted" style={{ fontWeight: 400 }}>(only the artwork you print, not product photos; optional now)</span></div>
        <div style={SLOT_GRID}>
          {VIEWS.map((view) => (
            <Slot key={view} label={view} url={prints[view]?.url} busy={!!busy[view]} setBusy={setBusyKey(view)} onError={setError}
              onDone={(url, file) => setPrint(view, { url, name: file.name })} onRemove={() => setPrint(view, null)} />
          ))}
        </div>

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

        {named.length > 0 && orderedSizes.length > 0 ? (
          <>
            <div className="ad-section-title" style={{ marginTop: 22 }}>Variants <span className="ad-muted" style={{ fontWeight: 400 }}>({variants.length}) — untick any color and size that does not exist</span></div>
            <div className="ad-tablewrap"><table className="ad-table">
              <thead><tr><th>Color</th>{orderedSizes.map((s) => <th key={s} style={{ textAlign: 'center' }}>{s}</th>)}</tr></thead>
              <tbody>{named.map((c) => (
                <tr key={c.id}><td>{c.name}</td>{orderedSizes.map((s) => (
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
                  <td><div style={{ display: 'flex', gap: 6, alignItems: 'center' }}><span style={{ fontFamily: 'monospace', whiteSpace: 'nowrap' }}>POD-{design?.product?.designNumber || '######'}-</span>
                    <input className="ad-input" aria-label={`SKU ending for ${r.color} ${r.size}`} style={{ fontFamily: 'monospace', minWidth: 160, flex: 1 }} value={skuEnds[r.key] ?? ''} placeholder={ends[i]} onChange={(e) => setSkuEnds((m) => ({ ...m, [r.key]: e.target.value.toUpperCase() }))} /></div></td></tr>
              ))}</tbody></table></div>
          </>
        ) : null}

        {forClient ? (
          <div className="ad-field" style={{ marginTop: 22 }}><label>What changed? (optional, the client sees this)</label><input className="ad-input" value={changeNote} onChange={(e) => setChangeNote(e.target.value)} placeholder="Made the logo bigger and added Navy" /></div>
        ) : null}

        <div className="ad-actions" style={{ marginTop: 26 }}>
          <button className="ad-btn ad-btn--primary" disabled={saving || uploading}>{saving ? 'Saving…' : uploading ? 'Waiting for uploads…' : design ? (forClient ? 'Save and send to client' : 'Save changes') : `Create product${variants.length ? ` (${variants.length} variants)` : ''}`}</button>
          <button type="button" className="ad-btn" onClick={onClose} disabled={saving}>Cancel</button>
        </div>
      </form>
    </div>
  );
}
