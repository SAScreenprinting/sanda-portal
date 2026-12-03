// Creating an invoice: next number is INV-1001, INV-1002, ... based on the highest existing number, not the row count.
export async function createInvoice(db, fields) {
  const { data: existing } = await db.from('invoices').select('invoice_number');
  const highest = (existing || []).reduce((m, r) => Math.max(m, Number(String(r.invoice_number || '').replace(/\D/g, '')) || 0), 1000);
  return db.from('invoices').insert({
    client_id: fields.client_id,
    order_id: fields.order_id || null,
    invoice_number: `INV-${highest + 1}`,
    amount: Math.round(fields.amount * 100) / 100,
    due_date: fields.due_date,
    paid: false,
    venmo_link: fields.venmo_link || null,
    zelle_info: fields.zelle_info || null,
  }).select().single();
}
