// Variants are generic "options". DB columns size/color hold option 1 / option 2;
// "Default" (or "N/A") means the option is not used.
const isUnset = (v) => !v || v === 'Default' || v === 'N/A';

export function variantLabel(variant) {
  if (!variant) return '';
  return [variant.size, variant.color].filter(v => !isUnset(v)).join(' / ');
}

export function isSingleItem(product) {
  return product?.variants?.length === 1 && isUnset(product.variants[0].size) && isUnset(product.variants[0].color);
}

export function optionLabels(product, fallback = {}) {
  const schema = typeof product?.variant_schema === 'string'
    ? (() => { try { return JSON.parse(product.variant_schema); } catch { return {}; } })()
    : (product?.variant_schema || {});
  return {
    dim1: schema.labels?.dim1 || fallback.dim1 || 'Option 1',
    dim2: schema.labels?.dim2 || fallback.dim2 || 'Option 2',
  };
}
