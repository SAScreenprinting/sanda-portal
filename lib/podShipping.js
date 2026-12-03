// The order app keeps track of which orders' shipping has been billed.
const UPSTREAM = process.env.DESIGNER_API_URL || 'https://sa-product-designer.fly.dev';

export async function podShipping(body) {
  try {
    const res = await fetch(`${UPSTREAM}/portal/pod-shipping`, {
      method: 'POST', headers: { 'x-portal-key': process.env.PORTAL_API_KEY || '', 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const out = await res.json().catch(() => ({}));
    return res.ok ? { ok: true, out } : { ok: false, out: { error: out.error || 'The order service did not accept that.' } };
  } catch {
    return { ok: false, out: { error: 'Could not reach the order service.' } };
  }
}
