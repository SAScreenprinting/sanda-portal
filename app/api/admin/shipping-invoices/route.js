import { getAuth, unauthorized, forbidden, serviceDb } from '@/lib/apiAuth';
import { createInvoice } from '@/lib/invoices';
import { podShipping } from '@/lib/podShipping';

export const dynamic = 'force-dynamic';

async function adminOnly() {
  const auth = await getAuth();
  if (!auth.user) return unauthorized();
  if (!auth.isAdmin) return forbidden();
  return null;
}

// Admin: one invoice for all the not-yet-billed shipping a client's buyers paid on shipped orders.
export async function POST(request) {
  const denied = await adminOnly();
  if (denied) return denied;
  const { clientId } = await request.json().catch(() => ({}));
  if (!clientId) return Response.json({ error: 'Choose a client.' }, { status: 400 });

  // Claim first, so the same orders cannot land on two invoices.
  const claim = await podShipping({ intent: 'claim', clientId });
  if (!claim.ok) return Response.json({ error: claim.out.error }, { status: 400 });
  const { token, total, orders } = claim.out;

  const db = serviceDb();
  const due = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
  const { data: invoice, error } = await createInvoice(db, { client_id: clientId, amount: Number(total), due_date: due });
  if (error) {
    await podShipping({ intent: 'release', token });
    return Response.json({ error: `No invoice was made. ${error.message}` }, { status: 500 });
  }
  const confirm = await podShipping({ intent: 'confirm', token, invoice: invoice.invoice_number });
  if (!confirm.ok) {
    // Take the invoice back rather than leave one that no order points to.
    await db.from('invoices').delete().eq('id', invoice.id);
    await podShipping({ intent: 'release', token });
    return Response.json({ error: `No invoice was made. ${confirm.out.error}` }, { status: 502 });
  }
  return Response.json({ ok: true, invoice, orders });
}

// Admin: bill or skip the shipping on an order that was cancelled after it shipped.
export async function PATCH(request) {
  const denied = await adminOnly();
  if (denied) return denied;
  const { orderId, bill } = await request.json().catch(() => ({}));
  if (!orderId || typeof bill !== 'boolean') return Response.json({ error: 'Choose whether to bill it.' }, { status: 400 });
  const done = await podShipping({ intent: 'decide', orderId, bill });
  return Response.json(done.ok ? { ok: done.out.ok } : { error: done.out.error }, { status: done.ok ? 200 : 502 });
}

// Admin: clear a billing attempt that never finished.
export async function DELETE(request) {
  const denied = await adminOnly();
  if (denied) return denied;
  const token = new URL(request.url).searchParams.get('token');
  if (!token) return Response.json({ error: 'token required' }, { status: 400 });
  const done = await podShipping({ intent: 'release', token });
  return Response.json(done.ok ? { ok: true } : { error: done.out.error }, { status: done.ok ? 200 : 502 });
}
