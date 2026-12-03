import { makeSku } from './designSku';
import { CLIENT_REVIEW, awaitingClient } from './designApproval';

// Print files of a design are listed in the Artwork vault as "Design #123456 - Front Print file".
// Rejecting one denies that design; approving them all again puts a denied design back.
export async function syncDesignWithArtwork(db, artworkId, status) {
  if (status !== 'rejected' && status !== 'approved') return null;
  const { data: file } = await db.from('artwork').select('name, client_id, admin_notes').eq('id', artworkId).maybeSingle();
  const number = /^Design #(\d{4,})\b/.exec(file?.name || '')?.[1];
  if (!number) return null;
  const { data: designs } = await db.from('saved_designs').select('id, product').eq('client_id', file.client_id).limit(500);
  const design = (designs || []).find((d) => String(d.product?.designNumber || '') === number);
  if (!design) return null;

  let next;
  if (status === 'rejected') {
    if (design.product.status === 'Denied') return null;
    const note = file.admin_notes && file.admin_notes !== 'Rejected by admin' ? file.admin_notes : 'The artwork for this design was rejected.';
    next = { ...design.product, status: 'Denied', reviewNote: note };
  } else {
    if (design.product.status !== 'Denied') return null;
    const { data: files } = await db.from('artwork').select('name, status').eq('client_id', file.client_id);
    if ((files || []).some((f) => f.status === 'rejected' && f.name?.startsWith(`Design #${number} `))) return null;
    // If the client has not approved it yet, it goes back to waiting for them
    next = { ...design.product, status: awaitingClient(design.product) ? CLIENT_REVIEW : 'Approved', reviewNote: '', sku: design.product.sku || makeSku(design.product) };
  }
  next.reviewedAt = new Date().toISOString();
  const { error } = await db.from('saved_designs').update({ product: next }).eq('id', design.id);
  return error ? null : { id: design.id, number, status: next.status };
}
