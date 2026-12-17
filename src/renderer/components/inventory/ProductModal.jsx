import React, { useState, useEffect } from 'react';
import { X, Plus, Trash2, Zap, Barcode, Printer } from 'lucide-react';
import { generateBarcodeSVG, generateBarcodeLabelHTML } from '../../utils/barcodeGenerator';
import { useAuth } from '../../context/AuthContext';
import { formatPKR, getCurrencySymbol } from '../../utils/formatPKR';

// Option-name presets per business type (fully editable per product)
const BUSINESS_PRESETS = {
  retail:      { dim1: 'Size',     dim2: 'Variant',   dim1ph: 'Small, Medium, Large', dim2ph: 'Red, Blue / Basic, Deluxe', nameph: 'e.g. Ceramic Mug' },
  electronics: { dim1: 'Storage',  dim2: 'Color',     dim1ph: '64GB, 128GB, 256GB',   dim2ph: 'Black, White, Silver',      nameph: 'e.g. Wireless Earbuds' },
  mobile:      { dim1: 'Storage',  dim2: 'Color',     dim1ph: '64GB, 128GB',          dim2ph: 'Black, Blue',               nameph: 'e.g. Phone Case' },
  grocery:     { dim1: 'Pack',     dim2: 'Type',      dim1ph: '250g, 500g, 1kg',      dim2ph: 'Regular, Organic',          nameph: 'e.g. Basmati Rice' },
  hardware:    { dim1: 'Size',     dim2: 'Finish',    dim1ph: '1/2", 3/4", 1"',       dim2ph: 'Steel, Brass',              nameph: 'e.g. Wood Screws' },
  stationery:  { dim1: 'Size',     dim2: 'Type',      dim1ph: 'A4, A5',               dim2ph: 'Ruled, Plain',              nameph: 'e.g. Notebook' },
  footwear:    { dim1: 'Size',     dim2: 'Color',     dim1ph: '39, 40, 41, 42',       dim2ph: 'Black, Brown',              nameph: 'e.g. Running Shoes' },
  restaurant:  { dim1: 'Portion',  dim2: 'Variation', dim1ph: 'Small, Medium, Large', dim2ph: 'Spicy, Regular, Mild',      nameph: 'e.g. Chicken Burger' },
  cafe:        { dim1: 'Size',     dim2: 'Variation', dim1ph: 'Small, Regular, Large',dim2ph: 'Hot, Iced',                 nameph: 'e.g. Cappuccino' },
  bakery:      { dim1: 'Size',     dim2: 'Flavor',    dim1ph: '1 lb, 2 lb',           dim2ph: 'Chocolate, Vanilla',        nameph: 'e.g. Birthday Cake' },
  pharmacy:    { dim1: 'Strength', dim2: 'Form',      dim1ph: '10mg, 20mg, 50mg',     dim2ph: 'Tablet, Syrup, Capsule',    nameph: 'e.g. Paracetamol 500mg' },
  salon:       { dim1: 'Duration', dim2: 'Type',      dim1ph: '30min, 60min',         dim2ph: 'Basic, Premium',            nameph: 'e.g. Haircut' },
  jewelry:     { dim1: 'Weight',   dim2: 'Metal',     dim1ph: '2g, 5g, 10g',          dim2ph: 'Gold, Silver',              nameph: 'e.g. Ring' },
  auto:        { dim1: 'Size',     dim2: 'Brand',     dim1ph: '13", 14", 15"',        dim2ph: 'Brand A, Brand B',          nameph: 'e.g. Engine Oil' },
  cosmetics:   { dim1: 'Size',     dim2: 'Shade',     dim1ph: '30ml, 50ml',           dim2ph: 'Light, Medium, Dark',       nameph: 'e.g. Face Cream' },
  toys:        { dim1: 'Age',      dim2: 'Variant',   dim1ph: '3+, 6+',               dim2ph: 'Red, Blue',                 nameph: 'e.g. Building Blocks' },
  furniture:   { dim1: 'Size',     dim2: 'Finish',    dim1ph: 'Single, Double',       dim2ph: 'Oak, Walnut',               nameph: 'e.g. Study Table' },
  pet:         { dim1: 'Pack',     dim2: 'Flavor',    dim1ph: '1kg, 3kg',             dim2ph: 'Chicken, Fish',             nameph: 'e.g. Dog Food' },
  other:       { dim1: 'Option 1', dim2: 'Option 2',  dim1ph: 'Value A, Value B',     dim2ph: 'Value X, Value Y',          nameph: 'e.g. Product name' },
};
const DEFAULT_PRESET = BUSINESS_PRESETS.retail;

const UNITS = [
  { id: 'pcs', label: 'Piece (pcs)' }, { id: 'kg', label: 'Kilogram (kg)' }, { id: 'g', label: 'Gram (g)' },
  { id: 'L', label: 'Litre (L)' }, { id: 'ml', label: 'Millilitre (ml)' }, { id: 'm', label: 'Metre (m)' },
  { id: 'cm', label: 'Centimetre (cm)' }, { id: 'ft', label: 'Foot (ft)' }, { id: 'box', label: 'Box' },
  { id: 'pack', label: 'Pack' }, { id: 'dozen', label: 'Dozen' }, { id: 'pair', label: 'Pair' },
  { id: 'service', label: 'Service' },
];
const DECIMAL_UNITS = ['kg', 'g', 'l', 'ml', 'm', 'cm', 'ft'];

const isUnset = (v) => !v || v === 'Default' || v === 'N/A';
const num = (v) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};

function safeGenerateBarcodeSVG(text, options = {}) {
  const safeText = String(text || '').replace(/[<>&"'`]/g, '');
  try {
    const svg = generateBarcodeSVG(safeText, options);
    if (!svg || typeof svg !== 'string' || !svg.includes('<svg')) throw new Error('Invalid SVG');
    return svg;
  } catch (err) {
    return '<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg"><rect width="100" height="100" fill="#f0f0f0"/></svg>';
  }
}

const escHtml = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export default function ProductModal({ product, onClose, onSaved }) {
  const { user, can } = useAuth();
  const canSeeCost = can('view_cost_profit');
  const symbol = getCurrencySymbol();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [categories, setCategories] = useState([]);
  const [preset, setPreset] = useState(DEFAULT_PRESET);
  const [formData, setFormData] = useState({ id: null, name: '', sku: '', category: '', unit: 'pcs', allow_decimal: false, reorder_level: 5 });
  const [labels, setLabels] = useState({ dim1: DEFAULT_PRESET.dim1, dim2: DEFAULT_PRESET.dim2 });
  const [variantMode, setVariantMode] = useState('none'); // 'none' | 'dim1' | 'dim2' | 'both'
  const [variants, setVariants] = useState([{ size: 'Default', color: 'Default', barcode: '', cost_price: 0, sale_price: '', stock_qty: 0 }]);
  const [tempDim1, setTempDim1] = useState('');
  const [tempDim2, setTempDim2] = useState('');
  const [previewBarcode, setPreviewBarcode] = useState(null);

  const hasVariants = variantMode !== 'none';
  const useDim1 = variantMode === 'dim1' || variantMode === 'both';
  const useDim2 = variantMode === 'dim2' || variantMode === 'both';

  useEffect(() => {
    window.api.posGetCategories?.().then(res => {
      const cats = res?.categories || [];
      setCategories(cats);
      if (!product) setFormData(f => ({ ...f, category: f.category || cats[0] || '' }));
    });
    window.api?.getStoreSettings?.().then(res => {
      const p = BUSINESS_PRESETS[res?.business_type] || DEFAULT_PRESET;
      setPreset(p);
      if (!product) setLabels({ dim1: p.dim1, dim2: p.dim2 });
    });
  }, []);

  useEffect(() => {
    if (!product) return;
    const schema = typeof product.variant_schema === 'string' ? JSON.parse(product.variant_schema || '{}') : (product.variant_schema || {});
    setFormData({
      id: product.id,
      name: product.name,
      sku: product.sku || '',
      category: product.category || '',
      unit: product.unit || 'pcs',
      allow_decimal: !!product.allow_decimal,
      reorder_level: product.reorder_level ?? 5,
    });

    const mapped = product.variants.map(v => ({
      id: v.id,
      size: v.size,
      color: v.color,
      barcode: v.barcode || '',
      sale_price: (v.price || 0) / 100,
      cost_price: (v.cost_price || 0) / 100,
      stock_qty: v.stock ?? 0,
      original_stock: v.stock ?? 0,
    }));
    setVariants(mapped);

    const usesDim1 = mapped.some(v => !isUnset(v.size));
    const usesDim2 = mapped.some(v => !isUnset(v.color));
    setVariantMode(usesDim1 && usesDim2 ? 'both' : usesDim1 ? 'dim1' : usesDim2 ? 'dim2' : 'none');
    setLabels({ dim1: schema.labels?.dim1 || 'Option 1', dim2: schema.labels?.dim2 || 'Option 2' });

    const d1 = [...new Set(mapped.map(v => v.size).filter(s => !isUnset(s)))];
    const d2 = [...new Set(mapped.map(v => v.color).filter(c => !isUnset(c)))];
    if (d1.length) setTempDim1(d1.join(', '));
    if (d2.length) setTempDim2(d2.join(', '));
  }, [product]);

  const makeSku = () => {
    const prefix = ((formData.category || '').replace(/[^a-z0-9]/gi, '').substring(0, 3).toUpperCase()) || 'ITM';
    const yr = new Date().getFullYear().toString().slice(-2);
    return `${prefix}-${yr}${Math.floor(1000 + Math.random() * 9000)}`;
  };

  const generateSKU = () => {
    const newSku = makeSku();
    setFormData(prev => ({ ...prev, sku: newSku }));
    if (!hasVariants) setVariants(prev => prev.map((v, i) => i === 0 && !v.barcode ? { ...v, barcode: newSku } : v));
  };

  const handleVariantModeChange = (mode) => {
    if (mode === variantMode) return;
    if (mode === 'none') {
      const first = variants[0];
      setVariants([{
        ...(first?.id && variants.length === 1 ? { id: first.id, original_stock: first.original_stock } : {}),
        size: 'Default', color: 'Default',
        barcode: first?.barcode || formData.sku || '',
        cost_price: first?.cost_price ?? 0, sale_price: first?.sale_price ?? '', stock_qty: first?.stock_qty ?? 0,
      }]);
    } else {
      // Keep rows that already have history; user regenerates the matrix for the new options
      setVariants(prev => prev.filter(v => v.id && (!isUnset(v.size) || !isUnset(v.color))));
    }
    setVariantMode(mode);
  };

  const generateMatrix = () => {
    const sku = formData.sku || makeSku();
    if (!formData.sku) setFormData(prev => ({ ...prev, sku }));

    const d1 = useDim1 ? tempDim1.split(',').map(s => s.trim()).filter(Boolean) : ['Default'];
    const d2 = useDim2 ? tempDim2.split(',').map(c => c.trim()).filter(Boolean) : ['Default'];
    if (d1.length === 0 || d2.length === 0) {
      setError(`Enter at least one value for ${useDim1 && d1.length === 0 ? labels.dim1 : labels.dim2} (comma separated).`);
      return;
    }
    setError('');
    const last = variants[variants.length - 1];
    const next = [];
    d1.forEach(a => d2.forEach(b => {
      const existing = variants.find(v => v.size === a && v.color === b);
      next.push(existing || {
        size: a, color: b,
        barcode: `${sku}-${[a, b].filter(x => x !== 'Default').join('-')}`.toUpperCase().replace(/\s+/g, ''),
        cost_price: last?.cost_price ?? 0, sale_price: last?.sale_price ?? '', stock_qty: 0,
      });
    }));
    setVariants(next);
  };

  const updateVariant = (i, field, value) => setVariants(p => p.map((v, idx) => idx === i ? { ...v, [field]: value } : v));
  const removeVariant = (i) => setVariants(p => p.filter((_, idx) => idx !== i));
  const addVariantRow = () => {
    const last = variants[variants.length - 1];
    setVariants(prev => [...prev, {
      size: useDim1 ? '' : 'Default', color: useDim2 ? '' : 'Default',
      barcode: `${formData.sku || 'ITEM'}-${Date.now().toString().slice(-5)}`.toUpperCase(),
      cost_price: last?.cost_price ?? 0, sale_price: last?.sale_price ?? '', stock_qty: 0,
    }]);
  };

  const handleUnitChange = (unit) => {
    setFormData(f => ({ ...f, unit, allow_decimal: DECIMAL_UNITS.includes(unit.toLowerCase()) }));
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setError('');
    if (!can('manage_products')) { setError('You are not allowed to add or edit products.'); return; }
    if (!formData.name.trim()) { setError('Product name is required.'); return; }
    if (variants.length === 0) { setError('Add at least one row, or switch to "Single item".'); return; }

    for (const v of variants) {
      if (useDim1 && isUnset(v.size)) { setError(`Every row needs a ${labels.dim1} value.`); return; }
      if (useDim2 && isUnset(v.color)) { setError(`Every row needs a ${labels.dim2} value.`); return; }
      if (!(num(v.sale_price) > 0)) { setError('Every row needs a selling price greater than zero.'); return; }
      if (num(v.stock_qty) < 0) { setError('Stock cannot be negative.'); return; }
      if (!formData.allow_decimal && !Number.isInteger(num(v.stock_qty))) { setError(`Whole numbers only for ${formData.unit} stock (or choose a weight / length unit).`); return; }
    }

    setLoading(true);
    const payloadVariants = variants.map(v => ({
      id: v.id,
      size: useDim1 ? String(v.size).trim() : 'Default',
      color: useDim2 ? String(v.color).trim() : 'Default',
      barcode: String(v.barcode || '').trim() || null,
      cost_price: Math.round(num(v.cost_price) * 100),
      sale_price: Math.round(num(v.sale_price) * 100),
      stock_qty: num(v.stock_qty),
      original_stock: v.original_stock,
    }));

    const res = await window.api.posSaveProduct({
      userId: user?.id,
      product: {
        ...formData,
        reorder_level: num(formData.reorder_level),
        variant_schema: {
          dimensions: [...(useDim1 ? ['size'] : []), ...(useDim2 ? ['color'] : [])],
          hasVariants,
          labels: { dim1: labels.dim1 || 'Option 1', dim2: labels.dim2 || 'Option 2' },
        },
      },
      variants: payloadVariants,
    });
    setLoading(false);
    if (res.success) onSaved();
    else setError(res.error || 'Could not save product.');
  };

  const variantText = (v) => [useDim1 ? v.size : null, useDim2 ? v.color : null].filter(x => x && !isUnset(x)).join(' / ');

  const printBarcode = (v) => {
    const html = generateBarcodeLabelHTML({
      productName: formData.name,
      variantDesc: hasVariants ? variantText(v) : '',
      barcode: v.barcode,
      price: Math.round(num(v.sale_price) * 100),
      sku: formData.sku,
    });
    const w = window.open('', '_blank', 'width=400,height=300');
    w.document.write(html);
    w.document.close();
    setTimeout(() => { w.focus(); w.print(); }, 300);
  };

  const printAllBarcodes = () => {
    const rows = variants.filter(v => v.barcode);
    if (rows.length === 0) return;
    const combined = `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>
      @page { margin: 2mm; size: 50mm 30mm; } body { margin:0; }
      .label { page-break-after: always; width: 50mm; height: 30mm; display:flex; flex-direction:column; align-items:center; justify-content:center; font-family:Arial; padding:2mm; }
      .name { font-size:8px; font-weight:bold; text-align:center; margin-bottom:1mm; } .variant { font-size:7px; color:#555; margin-bottom:1mm; }
      .price { font-size:12px; font-weight:bold; margin-top:1mm; } .sku { font-size:6px; color:#888; }
      .barcode-svg svg { max-width:44mm; height:auto; }
    </style></head><body>${rows.map(v => {
      const svg = generateBarcodeSVG(v.barcode, { height: 50, moduleWidth: 2, fontSize: '9px' });
      return `<div class="label"><div class="name">${escHtml(formData.name)}</div><div class="variant">${escHtml(hasVariants ? variantText(v) : '')}</div><div class="barcode-svg">${svg}</div><div class="price">${escHtml(formatPKR(Math.round(num(v.sale_price) * 100)))}</div><div class="sku">${escHtml(formData.sku)}</div></div>`;
    }).join('')}</body></html>`;
    const w = window.open('', '_blank', 'width=400,height=400');
    w.document.write(combined);
    w.document.close();
    setTimeout(() => { w.focus(); w.print(); }, 300);
  };

  const inp = 'w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-3 text-slate-200 focus:border-indigo-500 focus:outline-none';
  const cell = 'w-full min-w-0 bg-slate-800 text-[11px] py-1 px-2 rounded border border-slate-700 focus:border-indigo-500 focus:outline-none';
  const stockStep = formData.allow_decimal ? '0.001' : '1';

  const modeBtn = (mode, label) => (
    <button type="button" onClick={() => handleVariantModeChange(mode)}
      className={`px-3 py-2.5 rounded-xl text-xs font-bold border transition-all truncate ${variantMode === mode ? 'bg-indigo-600/20 border-indigo-500 text-indigo-300' : 'bg-slate-900 border-slate-700 text-slate-400 hover:border-slate-600'}`}>
      {label}
    </button>
  );

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
      <div className="bg-slate-900 border border-slate-700 rounded-3xl shadow-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden animate-slide-up">
        <div className="px-6 py-5 border-b border-slate-800 flex justify-between items-center gap-3 bg-slate-900/50">
          <div className="min-w-0">
            <h2 className="text-xl font-bold text-white">{product ? 'Edit Product' : 'Add New Product'}</h2>
            <p className="text-slate-500 text-xs mt-1">Prices, stock, options and barcodes. Tax is applied from Settings at checkout.</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {variants.some(v => v.barcode) && (
              <button type="button" onClick={printAllBarcodes}
                className="flex items-center gap-1.5 px-3 py-2 bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 rounded-xl text-xs font-bold hover:bg-emerald-500/20 transition-all">
                <Printer className="w-3.5 h-3.5" /> Print Labels
              </button>
            )}
            <button onClick={onClose} className="p-2 hover:bg-slate-800 rounded-full text-slate-400"><X className="w-6 h-6" /></button>
          </div>
        </div>

        <form onSubmit={handleSave} onKeyDown={e => { if (e.key === 'Enter' && e.target.tagName !== 'BUTTON' && e.target.tagName !== 'TEXTAREA') e.preventDefault(); }} className="flex-1 overflow-y-auto p-6 custom-scrollbar">
          {error && <div className="mb-5 p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-sm text-red-300">{error}</div>}

          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] gap-8">
            {/* Left: core details */}
            <div className="space-y-5 min-w-0">
              <h3 className="text-sm font-bold text-indigo-400 uppercase tracking-widest flex items-center gap-2"><Zap className="w-4 h-4" /> Core Details</h3>

              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5 px-1">Product Name</label>
                <input required type="text" value={formData.name} onChange={e => setFormData({ ...formData, name: e.target.value })} placeholder={preset.nameph} className={inp} />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="min-w-0">
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5 px-1">SKU / Code</label>
                  <div className="flex gap-2 min-w-0">
                    <input type="text" value={formData.sku} onChange={e => setFormData({ ...formData, sku: e.target.value })} placeholder="ITEM-101"
                      className="flex-1 min-w-0 bg-slate-800 border border-slate-700 rounded-xl px-3 py-3 text-slate-200 focus:border-indigo-500 focus:outline-none" />
                    <button type="button" onClick={generateSKU} className="shrink-0 px-3 bg-slate-800 border border-slate-700 rounded-xl text-indigo-400 hover:text-white hover:bg-indigo-600 transition-all" title="Auto-generate SKU">
                      <Zap className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <div className="min-w-0">
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5 px-1">Category</label>
                  <select value={formData.category} onChange={e => setFormData({ ...formData, category: e.target.value })} className={inp}>
                    {!categories.includes(formData.category) && <option value={formData.category}>{formData.category || '- None -'}</option>}
                    {categories.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5 px-1">Sold By</label>
                  <select value={formData.unit} onChange={e => handleUnitChange(e.target.value)} className={inp}>
                    {UNITS.map(u => <option key={u.id} value={u.id}>{u.label}</option>)}
                  </select>
                  <label className="flex items-center gap-2 mt-2 px-1 text-[11px] text-slate-400">
                    <input type="checkbox" checked={formData.allow_decimal} onChange={e => setFormData({ ...formData, allow_decimal: e.target.checked })} />
                    Allow fractional quantities (e.g. 1.25)
                  </label>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5 px-1">Low-stock Alert At</label>
                  <input type="number" min="0" step={stockStep} value={formData.reorder_level} onChange={e => setFormData({ ...formData, reorder_level: e.target.value })} className={inp} />
                  <p className="text-[10px] text-slate-500 mt-1 px-1">Flagged as low stock at or below this quantity.</p>
                </div>
              </div>

              <div className="bg-slate-800/40 border border-slate-700/50 rounded-2xl p-4">
                <p className="text-sm font-bold text-slate-200">Options</p>
                <p className="text-[11px] text-slate-500 mt-0.5 mb-3">Does this product come in different versions (size, weight, flavor, storage...)?</p>
                <div className="grid grid-cols-2 gap-2">
                  {modeBtn('none', 'Single item')}
                  {modeBtn('dim1', `By ${labels.dim1 || 'Option 1'}`)}
                  {modeBtn('dim2', `By ${labels.dim2 || 'Option 2'}`)}
                  {modeBtn('both', `${labels.dim1 || 'Option 1'} + ${labels.dim2 || 'Option 2'}`)}
                </div>

                {hasVariants && (
                  <div className="bg-indigo-500/5 border border-indigo-500/20 p-4 rounded-xl mt-4 space-y-3">
                    {useDim1 && (
                      <div className="grid grid-cols-[7rem_minmax(0,1fr)] gap-2 items-end">
                        <label className="block">
                          <span className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Option name</span>
                          <input value={labels.dim1} onChange={e => setLabels(l => ({ ...l, dim1: e.target.value }))} className={cell + ' text-slate-200 py-2'} />
                        </label>
                        <label className="block">
                          <span className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Values (comma separated)</span>
                          <input type="text" placeholder={preset.dim1ph} value={tempDim1} onChange={e => setTempDim1(e.target.value)} className={cell + ' text-slate-200 py-2'} />
                        </label>
                      </div>
                    )}
                    {useDim2 && (
                      <div className="grid grid-cols-[7rem_minmax(0,1fr)] gap-2 items-end">
                        <label className="block">
                          <span className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Option name</span>
                          <input value={labels.dim2} onChange={e => setLabels(l => ({ ...l, dim2: e.target.value }))} className={cell + ' text-slate-200 py-2'} />
                        </label>
                        <label className="block">
                          <span className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Values (comma separated)</span>
                          <input type="text" placeholder={preset.dim2ph} value={tempDim2} onChange={e => setTempDim2(e.target.value)} className={cell + ' text-slate-200 py-2'} />
                        </label>
                      </div>
                    )}
                    <button type="button" onClick={generateMatrix} className="w-full bg-indigo-600 hover:bg-indigo-500 text-white py-2.5 rounded-xl font-bold text-sm">
                      Generate Rows
                    </button>
                  </div>
                )}
              </div>

              {previewBarcode && (
                <div className="bg-white rounded-xl p-4 animate-fade-in">
                  <div dangerouslySetInnerHTML={{ __html: safeGenerateBarcodeSVG(previewBarcode, { height: 60 }) }} />
                </div>
              )}
            </div>

            {/* Right: rows */}
            <div className="flex flex-col min-w-0 min-h-[360px]">
              <h3 className="text-sm font-bold text-indigo-400 uppercase tracking-widest mb-4 flex items-center gap-2">
                <Barcode className="w-4 h-4" /> {hasVariants ? 'Versions' : 'Item Details'}
              </h3>

              <div className="flex-1 overflow-auto border border-slate-800 rounded-2xl bg-slate-950/30 p-2 custom-scrollbar">
                <table className="w-full text-left table-fixed">
                  <thead>
                    <tr className="text-[10px] uppercase font-bold text-slate-500 border-b border-slate-800">
                      {hasVariants && <th className="px-1.5 py-2 w-[24%]">{[useDim1 && labels.dim1, useDim2 && labels.dim2].filter(Boolean).join(' / ')}</th>}
                      <th className="px-1.5 py-2">Barcode</th>
                      {canSeeCost && <th className="px-1.5 py-2 w-[15%]">Cost {symbol}</th>}
                      <th className="px-1.5 py-2 w-[15%]">Price {symbol}</th>
                      <th className="px-1.5 py-2 w-[14%]">Stock</th>
                      <th className="px-1.5 py-2 w-12"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-900">
                    {variants.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-16 text-center text-slate-600 text-sm italic">Enter option values on the left and press Generate Rows.</td>
                      </tr>
                    ) : variants.map((v, idx) => (
                      <tr key={v.id || `new-${idx}`} className="hover:bg-slate-800/20 group">
                        {hasVariants && (
                          <td className="px-1.5 py-2">
                            <div className="flex flex-col gap-1">
                              {useDim1 && <input type="text" value={isUnset(v.size) ? '' : v.size} onChange={e => updateVariant(idx, 'size', e.target.value)} placeholder={labels.dim1} className={cell + ' text-slate-200 font-bold'} />}
                              {useDim2 && <input type="text" value={isUnset(v.color) ? '' : v.color} onChange={e => updateVariant(idx, 'color', e.target.value)} placeholder={labels.dim2} className={cell + ' text-amber-300'} />}
                            </div>
                          </td>
                        )}
                        <td className="px-1.5 py-2">
                          <input type="text" value={v.barcode} onChange={e => updateVariant(idx, 'barcode', e.target.value.toUpperCase())}
                            onFocus={() => setPreviewBarcode(v.barcode)} onBlur={() => setPreviewBarcode(null)}
                            placeholder="Scan or type" className={cell + ' text-slate-300 font-mono'} />
                        </td>
                        {canSeeCost && (
                          <td className="px-1.5 py-2">
                            <input type="number" min="0" step="any" value={v.cost_price} onChange={e => updateVariant(idx, 'cost_price', e.target.value)} className={cell + ' text-slate-400'} />
                          </td>
                        )}
                        <td className="px-1.5 py-2">
                          <input type="number" min="0" step="any" value={v.sale_price} onChange={e => updateVariant(idx, 'sale_price', e.target.value)} placeholder="0" className={cell + ' text-indigo-300 font-bold'} />
                        </td>
                        <td className="px-1.5 py-2">
                          <input type="number" min="0" step={stockStep} value={v.stock_qty} onChange={e => updateVariant(idx, 'stock_qty', e.target.value)} className={cell + ' text-emerald-400 font-bold'} />
                        </td>
                        <td className="px-1.5 py-2 text-right">
                          <div className="flex justify-end gap-1 opacity-60 group-hover:opacity-100 transition-opacity">
                            <button type="button" onClick={() => printBarcode(v)} disabled={!v.barcode} title="Print label" className="p-1 text-slate-500 hover:text-emerald-400 rounded disabled:opacity-30">
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                            {hasVariants && (
                              <button type="button" onClick={() => removeVariant(idx)} title="Remove row" className="p-1 text-slate-500 hover:text-red-500 rounded">
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {hasVariants && (
                <button type="button" onClick={addVariantRow}
                  className="mt-3 w-full py-2 border border-dashed border-slate-700 hover:border-indigo-500 text-slate-500 hover:text-indigo-400 rounded-xl text-xs font-bold transition-colors flex items-center justify-center gap-1.5">
                  <Plus className="w-3.5 h-3.5" /> Add Row
                </button>
              )}
              {product && (
                <p className="text-[10px] text-slate-500 mt-2">Stock changes made here are recorded in Stock History. For counts, damage or losses use "Adjust Stock" on the Inventory page.</p>
              )}
            </div>
          </div>

          <div className="mt-8 flex justify-end gap-3 border-t border-slate-800 pt-6">
            <button type="button" onClick={onClose} className="px-8 py-3 rounded-xl font-bold text-slate-400 hover:bg-slate-800">Cancel</button>
            <button type="submit" disabled={loading} className="px-10 py-3 bg-brand-600 hover:bg-brand-500 text-white rounded-xl font-bold shadow-lg shadow-brand-600/20 active:scale-95 disabled:opacity-50">
              {loading ? 'Saving...' : product ? 'Update Product' : 'Create Product'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
