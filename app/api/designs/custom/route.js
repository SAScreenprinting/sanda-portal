import { getAuth, unauthorized, forbidden, serviceDb } from '@/lib/apiAuth';
import { sanitizeCustom, picturesOf } from '@/lib/customDesign';
import { CLIENT_REVIEW } from '@/lib/designApproval';
import { skusForDesign, VIEWS } from '@/lib/designSku';
import { newDesignNumber } from '@/lib/designNumber';
import { sendDesignReviewEmail } from '@/lib/designEmail';

export const dynamic = 'force-dynamic';

// Admin only: make a POD product by hand (uploaded pictures, a typed blank name, chosen colors and sizes) for a client.
// It is saved approved with a design number, and every color/size gets its own SKU, so the client can add it to their store.
export async function POST(request) {
  const auth = await getAuth();
  if (!auth.user) return unauthorized();
  if (!auth.isAdmin) return forbidden();

  const d = await request.json().catch(() => ({}));
  const title = String(d.title || '').replace(/\s+/g, ' ').trim().slice(0, 150);
  if (!title) return Response.json({ error: 'Enter a product name.' }, { status: 400 });

  const base = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/artwork/`;
  const checked = sanitizeCustom(d, { imagePrefix: base });
  if (checked.error) return Response.json({ error: checked.error }, { status: 400 });
  const custom = checked.custom;

  const okUrl = (u) => (u && String(u).startsWith(base) ? String(u) : null);
  const prints = Object.fromEntries(VIEWS.map((v) => [v, okUrl(d.artwork?.[v])]).filter(([, url]) => url));
  // The product's own pictures come first for previews; a print file stands in for a side that has none
  const photos = picturesOf(custom.colors.find((c) => Object.keys(picturesOf(c)).length > 0));
  const picture = Object.values(photos)[0] || Object.values(prints)[0] || null;
  if (!picture) return Response.json({ error: 'Add at least one product picture (a color picture or the print file).' }, { status: 400 });

  const db = serviceDb();
  let ownerId = auth.user.id;
  let owner = null;
  if (d.forClientId) {
    const { data: target } = await db.from('profiles').select('id, email, business_name').eq('id', String(d.forClientId)).maybeSingle();
    if (!target) return Response.json({ error: 'That client was not found.' }, { status: 404 });
    ownerId = target.id;
    owner = target;
  }

  const needsClient = ownerId !== auth.user.id;
  const number = await newDesignNumber(db);
  if (!number) return Response.json({ error: 'Could not create a design number. Please try again.' }, { status: 500 });

  const skus = skusForDesign(number, ['Color', 'Size'], custom.variants, custom);
  const repeated = skus.find((s, i) => skus.indexOf(s) !== i);
  if (repeated) return Response.json({ error: `Two variants would have the SKU ${repeated.replace(`POD-${number}-`, '')}. Give each one a different ending.` }, { status: 400 });
  const product = {
    designNumber: number,
    status: needsClient ? CLIENT_REVIEW : 'Approved',
    ...(needsClient ? { needsClientApproval: true } : {}),
    productId: null,
    productTitle: title,
    productHandle: null,
    variantId: null,
    variantTitle: null,
    sku: `POD-${number}`,
    custom,
    hasScreenPrint: false,
    colorCounts: [],
    feeItems: [],
    reviewedAt: new Date().toISOString(),
    createdBy: 'S&A',
  };
  const previews = Object.fromEntries(VIEWS.map((v) => [v, photos[v] || prints[v]]).filter(([, url]) => url));
  const printFiles = Object.entries(prints).map(([view, url]) => ({ viewName: view, printAreaLabel: 'Print file', url }));

  const { data: row, error } = await db.from('saved_designs').insert({
    client_id: ownerId,
    name: `Design #${number}`,
    thumbnail: picture,
    product,
    decorations: { previews, printFiles, spec: null, custom: true },
  }).select('id').single();
  if (error) return Response.json({ error: error.message }, { status: 500 });

  // Keep the print files in the client's Artwork Library too
  if (printFiles.length) await db.from('artwork').insert(printFiles.map((f) => ({
    client_id: ownerId,
    name: `Design #${number} - ${f.viewName} ${f.printAreaLabel}`.slice(0, 120),
    file_url: f.url,
    thumbnail: f.url,
    file_type: 'PNG',
    tags: ['custom-design'],
  })));

  let emailed = false;
  if (d.forClientId && owner?.email) {
    emailed = await sendDesignReviewEmail({ to: owner.email, status: 'Assigned', design: { id: row.id, name: `Design #${number}`, product }, origin: new URL(request.url).origin });
  }

  return Response.json({
    ok: true, id: row.id, designNumber: number, sku: product.sku, needsClientApproval: needsClient,
    forClient: owner ? (owner.business_name || owner.email) : null, emailed,
    variants: custom.variants.map((v, i) => ({ color: v[0], size: v[1], sku: skus[i] })),
  });
}
