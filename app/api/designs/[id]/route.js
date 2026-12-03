import { createClient as createServiceClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase-server';
import { getAuth, forbidden } from '@/lib/apiAuth';
import { sendDesignReviewEmail } from '@/lib/designEmail';
import { makeSku } from '@/lib/designSku';
import { CLIENT_REVIEW, awaitingClient } from '@/lib/designApproval';

export const dynamic = 'force-dynamic';

export async function GET(request, { params }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return Response.json({ error: 'Not signed in' }, { status: 401 });
  const { id } = await params;
  const db = createServiceClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
  // S&A can open any design (to edit it); everyone else only their own
  const { isAdmin } = await getAuth();
  let query = db.from('saved_designs').select('*').eq('id', id);
  if (!isAdmin) query = query.eq('client_id', user.id);
  const { data } = await query.maybeSingle();
  if (!data) return Response.json({ error: 'Not found' }, { status: 404 });
  return Response.json({ design: data });
}

// Admin only: move a design through Submitted, In Setup and Live, or send it to the client for approval
export async function PATCH(request, { params }) {
  const auth = await getAuth();
  if (!auth.user) return Response.json({ error: 'Not signed in' }, { status: 401 });
  if (!auth.isAdmin) return forbidden();
  const { id } = await params;
  const { status, note, sku } = await request.json();
  const db0 = createServiceClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
  // Editing only the SKU
  if (sku !== undefined && !status) {
    const clean = String(sku).trim().toUpperCase().replace(/[^A-Z0-9._-]/g, '-').slice(0, 60);
    if (!clean) return Response.json({ error: 'SKU cannot be empty' }, { status: 400 });
    const { data: cur } = await db0.from('saved_designs').select('product').eq('id', id).maybeSingle();
    if (!cur) return Response.json({ error: 'Not found' }, { status: 404 });
    const { error: e3 } = await db0.from('saved_designs').update({ product: { ...(cur.product || {}), sku: clean } }).eq('id', id);
    if (e3) return Response.json({ error: e3.message }, { status: 500 });
    return Response.json({ ok: true, sku: clean });
  }
  if (!['Submitted', 'Approved', 'Denied', 'In Setup', 'Live', CLIENT_REVIEW].includes(status)) return Response.json({ error: 'Invalid status' }, { status: 400 });
  const db = createServiceClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
  const { data: row } = await db.from('saved_designs').select('id, name, client_id, product').eq('id', id).maybeSingle();
  if (!row) return Response.json({ error: 'Not found' }, { status: 404 });
  if (status === CLIENT_REVIEW) {
    if (row.product?.createdBy !== 'S&A' && !row.product?.needsClientApproval) return Response.json({ error: 'Only designs S&A made can be sent to the client for approval.' }, { status: 400 });
    const { data: client } = await db.from('profiles').select('email, is_admin').eq('id', row.client_id).maybeSingle();
    if (!client || client.is_admin || row.client_id === auth.user.id) return Response.json({ error: 'This design is on your own account, so there is no client to approve it.' }, { status: 400 });
    const product = { ...row.product, status, needsClientApproval: true, clientApprovedAt: null, clientNote: '', reviewNote: '', sku: row.product.sku || makeSku(row.product) };
    const { error: e4 } = await db.from('saved_designs').update({ product, updated_at: new Date().toISOString() }).eq('id', id);
    if (e4) return Response.json({ error: e4.message }, { status: 500 });
    const sent = row.product.status !== CLIENT_REVIEW && await sendDesignReviewEmail({ to: client.email, status: 'Assigned', design: { ...row, product }, origin: new URL(request.url).origin });
    return Response.json({ ok: true, emailed: !!sent, sku: product.sku });
  }
  // A design waiting on the client can be withdrawn (Denied), but only the client can approve it
  if (['Approved', 'In Setup', 'Live'].includes(status) && awaitingClient(row.product)) return Response.json({ error: 'The client has to approve this design. Use "Send to client for approval".' }, { status: 400 });
  const { error } = await db.from('saved_designs').update({ product: { ...(row.product || {}), status, reviewNote: status === 'Denied' ? (note || '') : (row.product?.reviewNote && status !== 'Approved' ? row.product.reviewNote : ''), reviewedAt: new Date().toISOString(), sku: (status === 'Approved' || status === 'In Setup' || status === 'Live') ? (row.product?.sku || makeSku(row.product)) : row.product?.sku }, updated_at: new Date().toISOString() }).eq('id', id);
  if (error) return Response.json({ error: error.message }, { status: 500 });

  // Tell the client when their design is approved or denied
  let emailed = false;
  if ((status === 'Approved' || status === 'Denied') && row.product?.status !== status) {
    const { data: client } = await db.from('profiles').select('email').eq('id', row.client_id).maybeSingle();
    emailed = await sendDesignReviewEmail({ to: client?.email, status, design: { ...row, product: { ...row.product, sku: row.product?.sku || makeSku(row.product) } }, note, origin: new URL(request.url).origin });
  }
  return Response.json({ ok: true, emailed, sku: (status === 'Approved' || status === 'In Setup' || status === 'Live') ? (row.product?.sku || makeSku(row.product)) : row.product?.sku });
}
