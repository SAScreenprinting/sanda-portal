import { isPortalKey } from '@/lib/podLink';
import { sendOrderAlert } from '@/lib/orderAlertEmail';

export const dynamic = 'force-dynamic';

// Called by the Shopify app (shared key) when a client's order comes in or is cancelled: emails S&A.
export async function POST(request) {
  if (!isPortalKey(request)) return Response.json({ error: 'Forbidden' }, { status: 403 });
  const body = await request.json().catch(() => null);
  if (!body || !['new', 'cancelled'].includes(body.event)) return Response.json({ error: 'Unknown notice.' }, { status: 400 });
  const out = await sendOrderAlert(body, process.env.NEXT_PUBLIC_SITE_URL || 'https://portal.sandascreenprinting.com');
  // A failure worth retrying answers with an error, so the app tries again.
  return Response.json(out.sent ? { sent: true } : { sent: false, error: 'The email was not sent.' }, { status: out.retry ? 502 : 200 });
}
