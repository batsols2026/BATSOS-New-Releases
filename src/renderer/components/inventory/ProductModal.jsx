import React, { useState, useEffect } from 'react';
import { X, Plus, Trash2, Zap, Barcode, Printer } from 'lucide-react';
import { generateBarcodeSVG, generateBarcodeLabelHTML } from '../../utils/barcodeGenerator';

const BUSINESS_CONFIG = {
  retail:      { dim1: 'Size',     dim2: 'Color',     dim1ph: 'S, M, L, XL',         dim2ph: 'Black, White, Blue',     nameph: 'e.g. Premium Cotton Shirt', multiDesc: 'multiple sizes / colours',          singleDesc: 'single item — no size or colour variants' },
  restaurant:  { dim1: 'Portion',  dim2: 'Variation', dim1ph: 'Small, Medium, Large', dim2ph: 'Spicy, Regular, Mild',   nameph: 'e.g. Chicken Burger',       multiDesc: 'multiple portions / variations',    singleDesc: 'single item — no portion or variation variants' },
  pharmacy:    { dim1: 'Strength', dim2: 'Form',      dim1ph: '10mg, 20mg, 50mg',     dim2ph: 'Tablet, Syrup, Capsule', nameph: 'e.g. Paracetamol 500mg',    multiDesc: 'multiple strengths / forms',        singleDesc: 'single item — no strength or form variants' },
  salon:       { dim1: 'Duration', dim2: 'Type',      dim1ph: '30min, 60min, 90min',  dim2ph: 'Basic, Premium',         nameph: 'e.g. Haircut',              multiDesc: 'multiple durations / types',        singleDesc: 'single service — no duration or type variants' },
  electronics: { dim1: 'Storage',  dim2: 'Color',     dim1ph: '64GB, 128GB, 256GB',   dim2ph: 'Black, White, Silver',   nameph: 'e.g. Samsung Galaxy A14',   multiDesc: 'multiple storage / colour options', singleDesc: 'single item — no storage or colour variants' },
  grocery:     { dim1: 'Weight',   dim2: 'Type',      dim1ph: '250g, 500g, 1kg',      dim2ph: 'Organic, Regular',       nameph: 'e.g. Basmati Rice',         multiDesc: 'multiple weights / types',          singleDesc: 'single item — no weight or type variants' },
};
const DEFAULT_BIZ = BUSINESS_CONFIG.retail;

// Safe barcode SVG generation with input sanitization
function safeGenerateBarcodeSVG(text, options = {}) {
  // Sanitize inputs to prevent XSS
  const safeText = String(text || '').replace(/[<>&"'`]/g, (char) => {
    const map = { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#x27;', '`': '&#x60;' };
    return map[char] || char;
  });

  try {
    const svg = generateBarcodeSVG(safeText, options);
    // Verify output is valid SVG
    if (!svg || typeof svg !== 'string' || !svg.includes('<svg') || !svg.includes('</svg>')) {
      throw new Error('Invalid SVG generated');
    }
    return svg;
  } catch (err) {
    console.error('Barcode generation failed:', err);
    return '<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg"><rect width="100" height="100" fill="#f0f0f0"/></svg>';
  }
}

export default function ProductModal({ product, onClose, onSaved }) {
  const [loading, setLoading] = useState(false);
  const [categories, setCategories] = useState([]);
  const [formData, setFormData] = useState({ id: null, name: '', sku: '', category: '', tax_rate: 17 });
  const [bizConfig, setBizConfig] = useState(DEFAULT_BIZ);
  const [hasVariants, setHasVariants] = useState(true); // toggle: does this product use variants?
  const [variantDimensions, setVariantDimensions] = useState(['color', 'size']); // selected dimensions
  const [variantMode, setVariantMode] = useState('both'); // 'none' | 'dim1' | 'dim2' | 'both'
  const [variants, setVariants] = useState([]);
  const [tempSizes, setTempSizes] = useState('');
  const [tempColors, setTempColors] = useState('');
  const [previewBarcode, setPreviewBarcode] = useState(null);

  useEffect(() => {
    window.api.posGetCategories?.().then(res => {
      const cats = res?.categories || [];
      setCategories(cats);
      if (!product) setFormData(f => ({ ...f, category: f.category || cats[0] || '' }));
    });
    window.api?.getStoreSettings?.().then(res => {
      if (res) setBizConfig(BUSINESS_CONFIG[res.business_type] || DEFAULT_BIZ);
    });
  }, []);

  useEffect(() => {
    if (product) {
      // Auto-generate SKU if the product was saved without one
      const existingSku = product.sku;
      const sku = existingSku || (() => {
        const p = ((product.category || '').substring(0, 3).toUpperCase()) || 'PRD';
        const yr = new Date().getFullYear().toString().slice(-2);
        return `${p}-${yr}${Math.floor(1000 + Math.random() * 9000)}`;
      })();
      setFormData({ id: product.id, name: product.name, sku, category: product.category, tax_rate: product.tax_rate });

      // Load variant schema if available
      let hv = true;
      let dims = ['color', 'size'];
      if (product.variant_schema) {
        const schema = typeof product.variant_schema === 'string' ? JSON.parse(product.variant_schema) : product.variant_schema;
        hv = schema.hasVariants !== false;
        dims = schema.dimensions || ['color', 'size'];
      }

      // Convert paisa to rupees for UI editing
      const mappedVariants = product.variants.map(v => ({
        ...v,
        sale_price: v.price / 100,
        cost_price: (v.cost_price || 0) / 100,
        stock_qty: v.stock_qty ?? v.stock ?? 0,
      }));
      setVariants(mappedVariants);

      // Pre-fill the generator inputs from existing variants so the user
      // doesn't have to retype everything when they want to regenerate.
      const uniqueSizes = [...new Set(mappedVariants.map(v => v.size).filter(s => s && s !== 'Default' && s !== 'N/A'))];
      const uniqueColors = [...new Set(mappedVariants.map(v => v.color).filter(c => c && c !== 'Default' && c !== 'N/A'))];
      if (uniqueSizes.length) setTempSizes(uniqueSizes.join(', '));
      if (uniqueColors.length) setTempColors(uniqueColors.join(', '));

      // Determine if this product has "real" variants (size/color) or just one generic one
      const isGeneric =
        mappedVariants.length === 1 &&
        (mappedVariants[0].size === 'N/A' || mappedVariants[0].size === 'Default') &&
        (mappedVariants[0].color === 'N/A' || mappedVariants[0].color === 'Default');
      if (isGeneric) hv = false;

      setHasVariants(hv);
      setVariantDimensions(dims);
      setVariantMode(
        !hv ? 'none'
        : (dims.includes('size') && dims.includes('color')) ? 'both'
        : dims.includes('size') ? 'dim1'
        : dims.includes('color') ? 'dim2'
        : 'none'
      );
    }
  }, [product]);

  // Switch between: no variants / dim1 only / dim2 only / both dimensions
  const handleVariantModeChange = (mode) => {
    setVariantMode(mode);
    if (mode === 'none') {
      setHasVariants(false);
      setVariantDimensions([]);
      // Preserve any existing price/stock from the first variant if available
      const existing = variants[0];
      setVariants([{
        size: 'Default',
        color: 'Default',
        barcode: formData.sku ? `${formData.sku}-DEFAULT` : '',
        cost_price: existing?.cost_price ?? 0,
        sale_price: existing?.sale_price ?? 0,
        stock_qty: existing?.stock_qty ?? 0,
      }]);
    } else {
      setHasVariants(true);
      setVariantDimensions(mode === 'both' ? ['size', 'color'] : mode === 'dim1' ? ['size'] : ['color']);
      // Clear so the user generates a fresh matrix matching the new dimensions
      setVariants([]);
    }
  };

  const generateSKU = () => {
    const prefix = ((formData.category || '').substring(0, 3).toUpperCase()) || 'PRD';
    const random = Math.floor(1000 + Math.random() * 9000);
    const date = new Date().getFullYear().toString().slice(-2);
    const newSku = `${prefix}-${date}${random}`;
    setFormData(prev => ({ ...prev, sku: newSku }));
    // Also update default variant barcode if not using variants
    if (!hasVariants && variants.length > 0) {
      setVariants(prev => prev.map((v, i) => i === 0 ? { ...v, barcode: `${newSku}-DEFAULT` } : v));
    }
  };

  const generateMatrix = () => {
    let currentSku = formData.sku;
    if (!currentSku) {
      const prefix = ((formData.category || '').substring(0, 3).toUpperCase()) || 'PRD';
      const date = new Date().getFullYear().toString().slice(-2);
      const random = Math.floor(1000 + Math.random() * 9000);
      currentSku = `${prefix}-${date}${random}`;
      setFormData(prev => ({ ...prev, sku: currentSku }));
    }

    // Support colors-only, sizes-only, or colors+sizes
    const hasSizes = variantDimensions.includes('size');
    const hasColors = variantDimensions.includes('color');

    const sizes = hasSizes ? tempSizes.split(',').map(s => s.trim()).filter(s => s) : ['Default'];
    const colors = hasColors ? tempColors.split(',').map(c => c.trim()).filter(c => c) : ['Default'];

    if ((hasSizes && sizes.length === 0) || (hasColors && colors.length === 0)) {
      const msg = hasSizes && hasColors ? 'Enter at least one size and one color' : hasSizes ? 'Enter at least one size' : 'Enter at least one color';
      alert(msg + ' (comma separated)');
      return;
    }

    const newV = [];
    sizes.forEach(s => {
      colors.forEach(c => {
        const ex = variants.find(v => v.size === s && v.color === c);
        newV.push(ex || {
          size: s,
          color: c,
          barcode: `${currentSku}-${s}-${c}`.toUpperCase(),
          cost_price: 0,
          sale_price: 0,
          stock_qty: 0
        });
      });
    });
    setVariants(newV);
  };

  const updateVariant = (i, field, value) =>
    setVariants(p => p.map((v, idx) => idx === i ? { ...v, [field]: value } : v));

  const removeVariant = (i) => setVariants(p => p.filter((_, idx) => idx !== i));

  const addVariantRow = () => {
    const sku = formData.sku || 'NEW';
    const lastV = variants[variants.length - 1];
    setVariants(prev => [...prev, {
      size: variantDimensions.includes('size') ? '' : 'Default',
      color: variantDimensions.includes('color') ? '' : 'Default',
      barcode: `${sku}-${Date.now()}`.toUpperCase(),
      cost_price: lastV?.cost_price ?? 0,
      sale_price: lastV?.sale_price ?? 0,
      stock_qty: 0,
    }]);
  };

  const handleSave = async (e) => {
    e.preventDefault();

    // For no-variants products, ensure we have a default variant row
    const finalVariants = !hasVariants
      ? variants.length > 0
        ? variants
        : [{ size: 'Default', color: 'Default', barcode: `${formData.sku}-DEFAULT`, cost_price: 0, sale_price: 0, stock_qty: 0 }]
      : variants;

    if (finalVariants.length === 0) {
      alert('Add at least one variant, or switch to "No Variants" mode.');
      return;
    }

    setLoading(true);
    // Convert back to paisa for DB
    const paisaVariants = finalVariants.map(v => ({
      ...v,
      cost_price: Math.round(Number(v.cost_price) * 100),
      sale_price: Math.round(Number(v.sale_price) * 100),
    }));

    // Include variant schema in product data
    const productWithSchema = {
      ...formData,
      variant_schema: {
        dimensions: variantDimensions,
        hasVariants: hasVariants
      }
    };

    const res = await window.api.posSaveProduct({ product: productWithSchema, variants: paisaVariants });
    setLoading(false);
    if (res.success) onSaved();
    else alert('Error: ' + res.error);
  };

  // Print barcode label for a variant
  const printBarcode = (v) => {
    const html = generateBarcodeLabelHTML({
      productName: formData.name,
      variantDesc: hasVariants ? `${v.size} / ${v.color}` : formData.name,
      barcode: v.barcode,
      price: v.sale_price * 100,
      sku: formData.sku,
    });
    const w = window.open('', '_blank', 'width=400,height=300');
    w.document.write(html);
    w.document.close();
    setTimeout(() => { w.focus(); w.print(); }, 300);
  };

  // Print ALL barcodes for this product
  const printAllBarcodes = () => {
    if (variants.length === 0) return;
    const combined = `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>
      @page { margin: 2mm; size: 50mm 30mm; } body { margin:0; } 
      .label { page-break-after: always; width: 50mm; height: 30mm; display:flex; flex-direction:column; align-items:center; justify-content:center; font-family:Arial; padding:2mm; }
      .name { font-size:8px; font-weight:bold; text-align:center; margin-bottom:1mm; } .variant { font-size:7px; color:#555; margin-bottom:1mm; }
      .price { font-size:12px; font-weight:bold; margin-top:1mm; } .sku { font-size:6px; color:#888; }
      .barcode-svg svg { max-width:44mm; height:auto; }
    </style></head><body>${variants.map(v => {
      // use a wider moduleWidth so printed bars are thicker and less prone to printer inaccuracies
      const svg = generateBarcodeSVG(v.barcode, { height: 50, moduleWidth: 2, fontSize: '9px' });
      const label = hasVariants ? `${v.size} / ${v.color}` : formData.name;
      return `<div class="label"><div class="name">${formData.name}</div><div class="variant">${label}</div><div class="barcode-svg">${svg}</div><div class="price">Rs ${Number(v.sale_price).toLocaleString()}</div><div class="sku">${formData.sku}</div></div>`;
    }).join('')}</body></html>`;
    const w = window.open('', '_blank', 'width=400,height=400');
    w.document.write(combined);
    w.document.close();
    setTimeout(() => { w.focus(); w.print(); }, 300);
  };

  /* ── Shared input class ── */
  const inp = 'w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-3 text-slate-200 focus:border-indigo-500 focus:outline-none';

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
      <div className="bg-slate-900 border border-slate-700 rounded-3xl shadow-2xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden animate-slide-up">
        {/* Header */}
        <div className="px-8 py-6 border-b border-slate-800 flex justify-between items-center bg-slate-900/50">
          <div>
            <h2 className="text-xl font-bold text-white">{product ? 'Edit Product' : 'Add New Product'}</h2>
            <p className="text-slate-500 text-xs mt-1">Configure product details and manage variants</p>
          </div>
          <div className="flex items-center gap-2">
            {variants.length > 0 && (
              <button
                type="button"
                onClick={printAllBarcodes}
                className="flex items-center gap-1.5 px-3 py-2 bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 rounded-xl text-xs font-bold hover:bg-emerald-500/20 transition-all"
              >
                <Printer className="w-3.5 h-3.5" /> Print All Barcodes
              </button>
            )}
            <button onClick={onClose} className="p-2 hover:bg-slate-800 rounded-full text-slate-400"><X className="w-6 h-6" /></button>
          </div>
        </div>

        <form onSubmit={handleSave} onKeyDown={e => { if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') e.preventDefault(); }} className="flex-1 overflow-y-auto p-8 custom-scrollbar">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-10">
            {/* ── Left: Core Details ── */}
            <div className="space-y-6">
              <h3 className="text-sm font-bold text-indigo-400 uppercase tracking-widest flex items-center gap-2">
                <Zap className="w-4 h-4" /> Core Details
              </h3>

              <div className="space-y-4">
                {/* Name */}
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5 px-1">Product Name</label>
                  <input
                    required type="text" value={formData.name}
                    onChange={e => setFormData({ ...formData, name: e.target.value })}
                    placeholder={bizConfig.nameph}
                    className={inp}
                  />
                </div>

                {/* SKU + Category */}
                <div className="grid grid-cols-2 gap-4">
                  <div className="relative">
                    <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5 px-1">Primary SKU</label>
                    <div className="flex gap-2 min-w-0">
                      <input
                        required type="text" value={formData.sku}
                        onChange={e => setFormData({ ...formData, sku: e.target.value })}
                        placeholder="SHIRT-101"
                        className="flex-1 min-w-0 bg-slate-800 border border-slate-700 rounded-xl px-4 py-3 text-slate-200 focus:border-indigo-500 focus:outline-none"
                      />
                      <button
                        type="button" onClick={generateSKU}
                        className="shrink-0 px-3 bg-slate-800 border border-slate-700 rounded-xl text-indigo-400 hover:text-white hover:bg-indigo-600 transition-all"
                        title="Auto-generate SKU"
                      >
                        <Zap className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5 px-1">Category</label>
                    <select
                      value={formData.category}
                      onChange={e => setFormData({ ...formData, category: e.target.value })}
                      className={inp}
                    >
                      {categories.map(c => <option key={c}>{c}</option>)}
                    </select>
                  </div>
                </div>

                {/* GST Rate */}
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5 px-1">GST Rate (%)</label>
                  <select
                    value={formData.tax_rate}
                    onChange={e => setFormData({ ...formData, tax_rate: parseInt(e.target.value) })}
                    className={inp}
                  >
                    <option value={17}>Standard (17%)</option>
                    <option value={8}>Reduced (8%)</option>
                    <option value={0}>Exempt (0%)</option>
                  </select>
                </div>
              </div>

              {/* ── Variants Mode ── */}
              <div className="bg-slate-800/40 border border-slate-700/50 rounded-2xl p-5">
                <div className="mb-3">
                  <p className="text-sm font-bold text-slate-200">Product Variants</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {hasVariants ? bizConfig.multiDesc : bizConfig.singleDesc}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => handleVariantModeChange('none')}
                    className={`px-3 py-2.5 rounded-xl text-xs font-bold border transition-all ${variantMode === 'none' ? 'bg-indigo-600/20 border-indigo-500 text-indigo-300' : 'bg-slate-900 border-slate-700 text-slate-400 hover:border-slate-600'}`}>
                    No Variants
                  </button>
                  <button type="button" onClick={() => handleVariantModeChange('both')}
                    className={`px-3 py-2.5 rounded-xl text-xs font-bold border transition-all ${variantMode === 'both' ? 'bg-indigo-600/20 border-indigo-500 text-indigo-300' : 'bg-slate-900 border-slate-700 text-slate-400 hover:border-slate-600'}`}>
                    {bizConfig.dim1} + {bizConfig.dim2}
                  </button>
                  <button type="button" onClick={() => handleVariantModeChange('dim1')}
                    className={`px-3 py-2.5 rounded-xl text-xs font-bold border transition-all ${variantMode === 'dim1' ? 'bg-indigo-600/20 border-indigo-500 text-indigo-300' : 'bg-slate-900 border-slate-700 text-slate-400 hover:border-slate-600'}`}>
                    {bizConfig.dim1} Only
                  </button>
                  <button type="button" onClick={() => handleVariantModeChange('dim2')}
                    className={`px-3 py-2.5 rounded-xl text-xs font-bold border transition-all ${variantMode === 'dim2' ? 'bg-indigo-600/20 border-indigo-500 text-indigo-300' : 'bg-slate-900 border-slate-700 text-slate-400 hover:border-slate-600'}`}>
                    {bizConfig.dim2} Only
                  </button>
                </div>

                {/* Only show variant generator when enabled */}
                {hasVariants && (
                  <div className="bg-indigo-500/5 border border-indigo-500/20 p-5 rounded-xl mt-4 space-y-4">
                    <p className="text-xs font-bold text-indigo-400 uppercase tracking-widest">Generate Variant Matrix</p>
                    {variantDimensions.includes('size') && (
                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1 px-1">
                          {bizConfig.dim1} (comma separated)
                        </label>
                        <input
                          type="text" placeholder={bizConfig.dim1ph} value={tempSizes}
                          onChange={e => setTempSizes(e.target.value)}
                          className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-200 focus:border-indigo-500 focus:outline-none mt-1"
                        />
                      </div>
                    )}
                    {variantDimensions.includes('color') && (
                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1 px-1">
                          {bizConfig.dim2} (comma separated)
                        </label>
                        <input
                          type="text" placeholder={bizConfig.dim2ph} value={tempColors}
                          onChange={e => setTempColors(e.target.value)}
                          className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-200 focus:border-indigo-500 focus:outline-none mt-1"
                        />
                      </div>
                    )}
                    <button
                      type="button" onClick={generateMatrix}
                      className="w-full bg-indigo-600 hover:bg-indigo-500 text-white py-2.5 rounded-xl font-bold text-sm"
                    >
                      Generate Base Matrix
                    </button>
                  </div>
                )}
              </div>

              {/* Barcode Preview */}
              {previewBarcode && (
                <div className="bg-white rounded-xl p-4 mt-4 animate-fade-in">
                  <div dangerouslySetInnerHTML={{ __html: safeGenerateBarcodeSVG(previewBarcode, { height: 60 }) }} />
                </div>
              )}
            </div>

            {/* ── Right: Variant / Item Table ── */}
            <div className="flex flex-col h-full min-h-[400px]">
              <h3 className="text-sm font-bold text-indigo-400 uppercase tracking-widest mb-6 flex items-center gap-2">
                <Barcode className="w-4 h-4" />
                {hasVariants ? 'Variant Matrix' : 'Item Details'}
              </h3>

              <div className="flex-1 overflow-y-auto border border-slate-800 rounded-2xl bg-slate-950/30 p-2 custom-scrollbar">
                <table className="w-full text-left">
                  <thead>
                    <tr className="text-[10px] uppercase font-bold text-slate-500 border-b border-slate-800">
                      {hasVariants && (
                        <th className="px-2 py-3">
                          {variantDimensions.includes('size') && variantDimensions.includes('color')
                            ? `${bizConfig.dim1} / ${bizConfig.dim2}`
                            : variantDimensions.includes('size')
                            ? bizConfig.dim1
                            : bizConfig.dim2}
                        </th>
                      )}
                      <th className="px-2 py-3">Barcode</th>
                      <th className="px-2 py-3">Cost</th>
                      <th className="px-2 py-3">Price</th>
                      <th className="px-2 py-3">Stock</th>
                      <th className="px-2 py-3"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-900">
                    {variants.length === 0 ? (
                      <tr>
                        <td colSpan={hasVariants ? 6 : 5} className="py-20 text-center text-slate-600 text-sm italic">
                          {hasVariants
                            ? 'No variants yet. Use the generator on the left.'
                            : 'Loading item details…'}
                        </td>
                      </tr>
                    ) : (
                      variants.map((v, idx) => (
                        <tr key={idx} className="hover:bg-slate-800/20 group">
                          {hasVariants && (
                            <td className="px-2 py-3">
                              <div className="flex flex-col gap-1">
                                {variantDimensions.includes('size') && (
                                  <input
                                    type="text" value={v.size}
                                    onChange={e => updateVariant(idx, 'size', e.target.value)}
                                    onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }}
                                    placeholder="Size"
                                    className="w-full bg-slate-800 text-[10px] text-slate-200 font-bold py-1 px-2 rounded border border-slate-700 focus:border-indigo-500 focus:outline-none"
                                  />
                                )}
                                {variantDimensions.includes('color') && (
                                  <input
                                    type="text" value={v.color}
                                    onChange={e => updateVariant(idx, 'color', e.target.value)}
                                    onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }}
                                    placeholder="Color"
                                    className="w-full bg-slate-800 text-[10px] text-amber-300 py-1 px-2 rounded border border-slate-700 focus:border-indigo-500 focus:outline-none"
                                  />
                                )}
                              </div>
                            </td>
                          )}
                          <td className="px-2 py-3">
                            <input
                              type="text" value={v.barcode}
                              onChange={e => updateVariant(idx, 'barcode', e.target.value.toUpperCase())}
                              onFocus={() => setPreviewBarcode(v.barcode)}
                              onBlur={() => setPreviewBarcode(null)}
                              onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }}
                              className="w-full bg-slate-800 text-[10px] text-slate-300 font-mono py-1 px-2 rounded border border-slate-700 focus:border-indigo-500 focus:outline-none"
                            />
                          </td>
                          <td className="px-2 py-3">
                            <input
                              type="number" value={v.cost_price}
                              onChange={e => updateVariant(idx, 'cost_price', parseInt(e.target.value) || 0)}
                              className="w-16 bg-slate-800 text-[10px] text-slate-400 py-1 px-2 rounded border border-slate-700 focus:border-indigo-500 focus:outline-none"
                            />
                          </td>
                          <td className="px-2 py-3">
                            <input
                              type="number" value={v.sale_price}
                              onChange={e => updateVariant(idx, 'sale_price', parseInt(e.target.value) || 0)}
                              className="w-16 bg-slate-800 text-[10px] text-indigo-300 font-bold py-1 px-2 rounded border border-slate-700 focus:border-indigo-500 focus:outline-none"
                            />
                          </td>
                          <td className="px-2 py-3">
                            <input
                              type="number" value={v.stock_qty}
                              onChange={e => updateVariant(idx, 'stock_qty', parseInt(e.target.value) || 0)}
                              className="w-16 bg-slate-800 text-[10px] text-emerald-400 font-bold py-1 px-2 rounded border border-slate-700 focus:border-indigo-500 focus:outline-none"
                            />
                          </td>
                          <td className="px-2 py-3 text-right">
                            <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                              <button
                                type="button" onClick={() => printBarcode(v)}
                                title="Print barcode" className="p-1 text-slate-600 hover:text-emerald-400 rounded"
                              >
                                <Printer className="w-3.5 h-3.5" />
                              </button>
                              {/* Only allow deletion on variant rows when variants are enabled */}
                              {hasVariants && (
                                <button
                                  type="button" onClick={() => removeVariant(idx)}
                                  className="p-1 text-slate-600 hover:text-red-500 rounded"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {hasVariants && (
                <button
                  type="button" onClick={addVariantRow}
                  className="mt-3 w-full py-2 border border-dashed border-slate-700 hover:border-indigo-500 text-slate-500 hover:text-indigo-400 rounded-xl text-xs font-bold transition-colors flex items-center justify-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Variant Row
                </button>
              )}
            </div>
          </div>

          {/* Footer */}
          <div className="mt-12 flex justify-end gap-4 border-t border-slate-800 pt-8">
            <button type="button" onClick={onClose} className="px-8 py-3 rounded-xl font-bold text-slate-400 hover:bg-slate-800">
              Cancel
            </button>
            <button
              type="submit" disabled={loading}
              className="px-10 py-3 bg-brand-600 hover:bg-brand-500 text-white rounded-xl font-bold shadow-lg shadow-brand-600/20 active:scale-95 disabled:opacity-50"
            >
              {loading ? 'Saving...' : product ? 'Update Product' : 'Create Product'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
