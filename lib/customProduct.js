import { sanitizeCustom, picturesOf } from './customDesign';
import { skusForDesign, VIEWS } from './designSku';

// Turns what the "Add a product" form sent into the stored product: used when it is created and when it is edited.
export function buildCustomProduct(d, { imagePrefix }) {
  const title = String(d.title || '').replace(/\s+/g, ' ').trim().slice(0, 150);
  if (!title) return { error: 'Enter a product name.' };
  const checked = sanitizeCustom(d, { imagePrefix });
  if (checked.error) return { error: checked.error };
  const custom = checked.custom;

  const okUrl = (u) => (u && String(u).startsWith(imagePrefix) ? String(u) : null);
  const prints = Object.fromEntries(VIEWS.map((v) => [v, okUrl(d.artwork?.[v])]).filter(([, url]) => url));
  // The product's own pictures come first for previews; a print file stands in for a side that has none
  const photos = picturesOf(custom.colors.find((c) => Object.keys(picturesOf(c)).length > 0));
  const picture = Object.values(photos)[0] || Object.values(prints)[0] || null;
  if (!picture) return { error: 'Add at least one product picture (a color picture or the print file).' };

  return {
    title,
    custom,
    picture,
    previews: Object.fromEntries(VIEWS.map((v) => [v, photos[v] || prints[v]]).filter(([, url]) => url)),
    printFiles: Object.entries(prints).map(([view, url]) => ({ viewName: view, printAreaLabel: 'Print file', url })),
  };
}

/** The error to show if two variants would share a SKU, else null. */
export function repeatedSku(number, custom) {
  const skus = skusForDesign(number, ['Color', 'Size'], custom.variants, custom);
  const repeated = skus.find((s, i) => skus.indexOf(s) !== i);
  return repeated ? `Two variants would have the SKU ${repeated.replace(`POD-${number}-`, '')}. Give each one a different ending.` : null;
}
