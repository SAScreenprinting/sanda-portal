import { getAuth, unauthorized, forbidden, serviceDb } from '@/lib/apiAuth';
import { buildCustomProduct, repeatedSku } from '@/lib/customProduct';
import { keepSkus, approvedSnapshot, syncPrintFiles } from '@/lib/designRevision';
import { makeSku } from '@/lib/designSku';
import { CLIENT_REVIEW } from '@/lib/designApproval';
import { sendDesignReviewEmail } from '@/lib/designEmail';

export const dynamic = 'force-dynamic';

const bad = (error, status = 400) => Response.json({ error }, { status });

// Admin only: change an existing design. It keeps its number and SKUs. A client's design goes back to them to approve.
export async function PUT(request, { params }) {
  const auth = await getAuth();
  if (!auth.user) return unauthorized();
  if (!auth.isAdmin) return forbidden();
  const { id } = await params;
  const d = await request.json().catch(() => ({}));

  const db = serviceDb();
  const { data: row } = await db.from('saved_designs').select('id, name, client_id, product, decorations, thumbnail').eq('id', id).maybeSingle();
  if (!row) return bad('Design not found', 404);
  const number = row.product?.designNumber;
  if (!number) return bad('This design has no design number, so it cannot be edited.');

  let changes, previews, printFiles, spec, thumbnail, tag;
  if (row.product.custom) {
    const built = buildCustomProduct(d, { imagePrefix: `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/artwork/` });
    if (built.error) return bad(built.error);
    const custom = keepSkus(number, row.product.custom, built.custom);
    const clash = repeatedSku(number, custom);
    if (clash) return bad(clash);
    changes = { productTitle: built.title, custom };
    ({ previews, printFiles } = built);
    spec = null;
    thumbnail = built.picture;
    tag = 'custom-design';
  } else {
    // Reopened in the Design Studio: same catalog product, new artwork
    if (String(d.productId || '') !== String(row.product.productId || '')) return bad('This design belongs to a different product.');
    if (!d.spec?.views?.length || !d.previewImageUrls || !Object.keys(d.previewImageUrls).length) return bad('The studio did not send the updated artwork.');
    const variantTitle = d.variantTitle || null;
    changes = {
      variantId: d.variantId || row.product.variantId, variantTitle, studioDesignId: d.designId || row.product.studioDesignId,
      hasScreenPrint: !!d.hasScreenPrint, colorCounts: d.colorCounts || [], feeItems: d.feeItems || [],
    };
    // The SKU stays unless the color or size itself changed
    if (!row.product.sku || variantTitle !== (row.product.variantTitle || null)) changes.sku = makeSku({ ...row.product, ...changes });
    previews = d.previewImageUrls;
    printFiles = d.printFileUrls || [];
    spec = d.spec;
    thumbnail = Object.values(previews)[0];
    tag = 'design-studio';
  }

  const { data: owner } = await db.from('profiles').select('email, is_admin, business_name').eq('id', row.client_id).maybeSingle();
  const forClient = row.client_id !== auth.user.id && !owner?.is_admin;
  const { data: publications } = await db.from('design_publications').select('id').eq('design_id', id);
  const published = publications?.length || 0;

  const now = new Date().toISOString();
  const note = String(d.changeNote || '').trim().slice(0, 500);
  const product = {
    ...row.product, ...changes,
    status: forClient ? CLIENT_REVIEW : 'Approved',
    ...(forClient ? { needsClientApproval: true } : {}),
    clientApprovedAt: null, clientNote: '', reviewNote: '', reviewedAt: now,
    revision: (row.product.revision || 1) + 1, revisionNote: note,
  };
  if (!product.sku) product.sku = makeSku(product);
  const decorations = { ...(row.decorations || {}), previews, printFiles, spec };
  const approved = forClient ? approvedSnapshot(row, published) : null;
  if (approved) decorations.approved = approved;
  else delete decorations.approved;

  const { error } = await db.from('saved_designs').update({ product, decorations, thumbnail, updated_at: now }).eq('id', id);
  if (error) return bad(error.message, 500);
  await syncPrintFiles(db, row, printFiles, tag);

  let emailed = false;
  if (forClient && owner?.email) {
    emailed = await sendDesignReviewEmail({ to: owner.email, status: 'Revised', design: { id, name: row.name, product }, note, origin: new URL(request.url).origin });
  }
  return Response.json({ ok: true, designNumber: number, status: product.status, needsClientApproval: forClient, sentTo: forClient ? (owner?.business_name || owner?.email || 'the client') : null, emailed, published, sku: product.sku });
}
