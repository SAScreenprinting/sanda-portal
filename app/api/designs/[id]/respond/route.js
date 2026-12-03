import { getAuth, unauthorized, serviceDb } from '@/lib/apiAuth';
import { makeSku } from '@/lib/designSku';
import { CLIENT_REVIEW, CHANGES } from '@/lib/designApproval';
import { sendClientDecisionEmail } from '@/lib/designEmail';

export const dynamic = 'force-dynamic';

// The client's answer on a design S&A made for them: approve it, or ask for changes. Only its owner can answer.
export async function POST(request, { params }) {
  const auth = await getAuth();
  if (!auth.user) return unauthorized();
  const { id } = await params;
  const { action, note } = await request.json().catch(() => ({}));
  if (action !== 'approve' && action !== 'changes') return Response.json({ error: 'Choose to approve or to ask for changes.' }, { status: 400 });
  const text = String(note || '').trim().slice(0, 1000);
  if (action === 'changes' && !text) return Response.json({ error: 'Tell S&A what to change.' }, { status: 400 });

  const db = serviceDb();
  const { data: row } = await db.from('saved_designs').select('id, name, product, decorations').eq('id', id).eq('client_id', auth.user.id).maybeSingle();
  if (!row) return Response.json({ error: 'Design not found' }, { status: 404 });
  const moved = 'This design is no longer waiting for your approval. Refresh the page.';
  if (row.product?.status !== CLIENT_REVIEW) return Response.json({ error: moved }, { status: 409 });

  const now = new Date().toISOString();
  const product = action === 'approve'
    ? { ...row.product, status: 'Approved', clientApprovedAt: now, clientNote: '', reviewNote: '', sku: row.product.sku || makeSku(row.product) }
    : { ...row.product, status: CHANGES, clientNote: text };
  // Once approved, orders use this version, so the earlier approved one is no longer needed
  const decorations = { ...(row.decorations || {}) };
  if (action === 'approve') delete decorations.approved;
  // Only if it is still waiting, so an answer can't undo something S&A changed in the meantime
  const { data: saved, error } = await db.from('saved_designs').update({ product, decorations, updated_at: now }).eq('id', id).eq('product->>status', CLIENT_REVIEW).select('id');
  if (error) return Response.json({ error: error.message }, { status: 500 });
  if (!saved?.length) return Response.json({ error: moved }, { status: 409 });

  const { data: who } = await db.from('profiles').select('business_name, contact_name, email').eq('id', auth.user.id).maybeSingle();
  await sendClientDecisionEmail({ approved: action === 'approve', design: { ...row, product }, who: who?.business_name || who?.contact_name || who?.email, note: text, origin: new URL(request.url).origin });
  return Response.json({ ok: true, product });
}
