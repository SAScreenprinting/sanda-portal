// The studio gets its product data from the S&A Shopify store, so it arrives with online
// store prices. POD pricing is separate: it comes from Admin > Pricing (pod_pricing).

export function podCost(row) {
  if (!row) return 0;
  const total = Number(row.base_cost || 0) + Number(row.print_cost || 0) + Number(row.shipping_cost || 0);
  return total > 0 ? +total.toFixed(2) : 0;
}

// Swap every store price for the POD price. With no POD price set, prices are left blank,
// which the studio hides, so a store price is never shown in the portal.
export function applyPodPricing(bootstrap, row) {
  const cost = podCost(row);
  return {
    ...bootstrap,
    volumeTiersRaw: null,
    podPrice: cost || null,
    variants: (bootstrap.variants || []).map((v) => ({ ...v, priceAmount: cost, price: cost ? `$${cost.toFixed(2)}` : '' })),
  };
}

// Print, screen and digitizing fees in the studio settings are online store fees too
export function withoutStoreFees(settings) {
  return { ...settings, feeVariants: {}, feeVariantPrices: {} };
}
