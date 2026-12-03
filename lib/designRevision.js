import { skusForDesign, buildVariantSkus, skuKey } from './designSku';

export const READY = ['Approved', 'In Setup', 'Live'];
const NAMES = ['Color', 'Size'];

/**
 * An edited product keeps the SKU of every color/size it already had (stores and orders know them by it),
 * unless a different ending was typed. New combinations never take an ending that is already in use.
 */
export function keepSkus(number, before, after) {
  const prefix = `POD-${number}-`;
  const old = new Map(skusForDesign(number, NAMES, before.variants, before).map((s, i) => [skuKey(before.variants[i]), s.slice(prefix.length)]));
  const auto = buildVariantSkus(number, NAMES, after.variants).map((s) => s.slice(prefix.length));
  const ends = {};
  for (const v of after.variants) {
    const k = skuKey(v);
    const end = after.skuEnds?.[k] || old.get(k);
    if (end) ends[k] = end;
  }
  const used = new Set(Object.values(ends));
  after.variants.forEach((v, i) => {
    const k = skuKey(v);
    if (ends[k]) return;
    let end = auto[i];
    for (let n = 2; used.has(end); n++) end = `${auto[i]}-${n}`;
    ends[k] = end;
    used.add(end);
  });
  return { ...after, skuEnds: ends };
}

/**
 * While a changed design waits for the client, orders keep printing the version they approved.
 * Returns that version, or null when there is nothing to fall back on.
 */
export function approvedSnapshot(row, published) {
  if (row.decorations?.approved) return row.decorations.approved;
  if (!READY.includes(row.product?.status) && !published) return null;
  return { previews: row.decorations?.previews || {}, printFiles: row.decorations?.printFiles || [], blank: row.product?.custom?.blank || null };
}

/**
 * Keeps the Artwork vault in step with an edited design's print files. Files no longer used are renamed
 * "Previous: ..." (kept, but no longer tied to the design) and new ones are added.
 */
export async function syncPrintFiles(db, row, printFiles, tag) {
  const number = row.product?.designNumber;
  if (!number) return;
  const prefix = `Design #${number} - `;
  const { data } = await db.from('artwork').select('id, name, file_url, status').eq('client_id', row.client_id);
  const current = (data || []).filter((f) => f.name?.startsWith(prefix));
  const wanted = new Set(printFiles.map((f) => f.url));
  const have = new Set();
  for (const file of current) {
    if (wanted.has(file.file_url) && !have.has(file.file_url)) {
      have.add(file.file_url);
      if (file.status === 'rejected') await db.from('artwork').update({ status: 'approved' }).eq('id', file.id);
    } else {
      await db.from('artwork').update({ name: `Previous: ${file.name}`.slice(0, 120) }).eq('id', file.id);
    }
  }
  const added = printFiles.filter((f) => !have.has(f.url));
  if (added.length) await db.from('artwork').insert(added.map((f) => ({
    client_id: row.client_id,
    name: `${prefix}${f.viewName} ${f.printAreaLabel}`.slice(0, 120),
    file_url: f.url,
    thumbnail: f.url,
    file_type: 'PNG',
    tags: [tag],
  })));
}
