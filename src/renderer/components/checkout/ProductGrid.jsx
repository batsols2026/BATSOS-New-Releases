import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Search, ScanLine } from 'lucide-react';
import { formatPKR } from '../../utils/formatPKR';
import { normalizeBarcode } from '../../utils/barcodeGenerator';

const ProductCard = React.memo(function ProductCard({ product, onAddToCart }) {
  const [selectedColor, setSelectedColor] = useState(null);

  // Check if this product has "real" variants or just a default one
  const isNoVariant =
    product.variants.length === 1 &&
    product.variants[0].size === 'Default' &&
    product.variants[0].color === 'Default';

  // Group variants by color (only relevant when hasVariants)
  const colorGroups = useMemo(() => product.variants.reduce((acc, v) => {
    if (!acc[v.color]) acc[v.color] = [];
    acc[v.color].push(v);
    return acc;
  }, {}), [product.variants]);

  const colors = useMemo(() => Object.keys(colorGroups), [colorGroups]);
  
  // Initialize selected color if not set
  useEffect(() => {
    if (!selectedColor && colors.length > 0) {
      setSelectedColor(colors[0]);
    }
  }, [colors, selectedColor]);

  const currentVariants = isNoVariant ? product.variants : (colorGroups[selectedColor] || []);

  // Helper for color dots - if it's a known color name, use it, otherwise fall back to CSS color parsing
  const getColorStyle = (colorName) => {
    const name = colorName.toLowerCase().trim();
    const colorMap = {
      'red': '#ef4444', 'blue': '#3b82f6', 'green': '#22c55e',
      'yellow': '#eab308', 'black': '#000000', 'white': '#ffffff', 'off white': '#faf6f0', 'off-white': '#faf6f0', 'ivory': '#fffff0',
      'gray': '#6b7280', 'grey': '#6b7280', 'charcoal': '#36454f', 'silver': '#c0c0c0',
      'pink': '#ec4899', 'baby pink': '#f9c5d1', 'hot pink': '#ff69b4', 'magenta': '#ff2fa8', 'fuchsia': '#e0218a', 'salmon': '#fa8072', 'coral': '#ff7f50',
      'purple': '#a855f7', 'violet': '#8b5cf6', 'lavender': '#e6e6fa', 'lilac': '#c8a2c8', 'plum': '#8e4585', 'mauve': '#b784a7', 'indigo': '#4b0082',
      'orange': '#f97316', 'rust': '#b7410e', 'gold': '#d4af37', 'mustard': '#e1ad01', 'amber': '#ffbf00',
      'brown': '#78350f', 'tan': '#d2b48c', 'khaki': '#c3b091', 'chocolate': '#7b3f00', 'beige': '#f5e0c3', 'cream': '#fff1d6',
      'skin': '#f4c6a8', 'peach': '#ffdab9', 'maroon': '#7f1d1d', 'wine': '#722f37', 'burgundy': '#800020',
      'navy': '#1e40af', 'royal blue': '#4169e1', 'sky blue': '#87ceeb', 'turquoise': '#40e0d0',
      'teal': '#0d9488', 'olive': '#6b8e23', 'cyan': '#06b6d4', 'mint': '#98ff98', 'lime': '#a3e635'
    };
    if (colorMap[name]) return colorMap[name];

    // Fallback: let the browser resolve any valid CSS color name (e.g. "lavenderblush", "tomato")
    if (typeof document !== 'undefined') {
      const probe = new Option().style;
      probe.color = '';
      probe.color = name.replace(/\s+/g, '');
      if (probe.color !== '') return name.replace(/\s+/g, '');
    }
    return '#64748b';
  };

  return (
    <div className="bg-slate-800/40 rounded-xl p-4 flex flex-col justify-between border border-slate-700/50 hover:border-slate-600 transition-colors">
      <div>
        <div className="flex items-center justify-between mb-1">
          <div className="text-xs font-semibold text-indigo-400">{product.sku}</div>
          <div className="text-[9px] px-1.5 py-0.5 rounded bg-slate-700 text-slate-400 font-medium">{product.category}</div>
        </div>
        <h3 className="text-sm font-medium text-slate-200 line-clamp-2 mb-3">{product.name}</h3>

        {/* Color Selection — only shown for products with real variants */}
        {!isNoVariant && colors.length > 1 && (
          <div className="flex flex-wrap gap-2 mb-4">
            {colors.map(color => (
              <button
                key={color}
                onClick={() => setSelectedColor(color)}
                title={color}
                className={`w-5 h-5 rounded-full border-2 transition-all ${
                  selectedColor === color ? 'border-indigo-500 scale-125' : 'border-transparent hover:scale-110'
                }`}
                style={{ backgroundColor: getColorStyle(color) }}
              />
            ))}
          </div>
        )}
      </div>

      <div className="mt-auto space-y-1.5">
        {isNoVariant ? (
          /* No-variant product: single add button */
          (() => {
            const variant = product.variants[0];
            const oos = variant.stock <= 0;
            return (
              <button
                onClick={() => !oos && onAddToCart(product, variant)}
                disabled={oos}
                className={`w-full text-left px-2.5 py-1.5 border rounded-lg transition-all group flex justify-between items-center ${
                  oos
                    ? 'bg-slate-900/30 border-slate-800 opacity-40 cursor-not-allowed'
                    : 'bg-slate-900/60 hover:bg-indigo-500/20 hover:border-indigo-500/50 border-slate-700/50'
                }`}
              >
                <span className="text-[11px] font-bold text-slate-400">
                  {oos ? '❌ Out of Stock' : `${variant.stock} in stock`}
                </span>
                <span className="text-[11px] font-bold text-slate-200">{formatPKR(variant.price)}</span>
              </button>
            );
          })()
        ) : (
          /* Variant product: size buttons per color */
          currentVariants.map(variant => {
            const oos = variant.stock <= 0;
            return (
              <button
                key={variant.id}
                onClick={() => !oos && onAddToCart(product, variant)}
                disabled={oos}
                className={`w-full text-left px-2.5 py-1.5 border rounded-lg transition-all group flex justify-between items-center ${
                  oos
                    ? 'bg-slate-900/30 border-slate-800 opacity-40 cursor-not-allowed'
                    : 'bg-slate-900/60 hover:bg-indigo-500/20 hover:border-indigo-500/50 border-slate-700/50'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span className={`text-[11px] font-bold min-w-[1.5rem] h-6 px-1 rounded flex items-center justify-center ${
                    oos ? 'bg-slate-800 text-slate-600' : 'bg-slate-800 text-indigo-400 group-hover:bg-indigo-500/30 group-hover:text-white'
                  }`}>
                    {variant.size}
                  </span>
                  {oos ? (
                    <span className="text-[9px] text-red-500/80 font-bold uppercase tracking-tighter">Out</span>
                  ) : variant.stock <= 5 ? (
                    <span className="text-[9px] text-amber-500 font-bold">{variant.stock} left</span>
                  ) : null}
                </div>
                <span className="text-[11px] font-bold text-slate-200">{formatPKR(variant.price)}</span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
});

export default function ProductGrid({ onAddToCart, catalog, loading }) {
  const [filter, setFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [scanMode, setScanMode] = useState(false);
  const [scanError, setScanError] = useState('');
  const scanRef = useRef(null);
  const scanTimeoutRef = useRef(null);
  const searchRef = useRef(null);

  useEffect(() => {
    if (scanMode && scanRef.current) {
      scanRef.current.focus();
      scanRef.current.value = '';
    }
  }, [scanMode]);

  useEffect(() => {
    const handler = (e) => {
      if (e.key === 'F2') { e.preventDefault(); setScanMode(v => !v); }
      if (e.key === 'F3') {
        e.preventDefault();
        setScanMode(false);
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  // These must be declared before any early return to satisfy Rules of Hooks
  const categories = useMemo(() => ['All', ...new Set(catalog.map(p => p.category))], [catalog]);
  const filtered = useMemo(() => catalog.filter(p => {
    const mc = filter === 'All' || p.category === filter;
    if (!search.trim()) return mc;
    const q = search.toLowerCase();
    return mc && (p.name.toLowerCase().includes(q) || (p.sku || '').toLowerCase().includes(q) || p.variants.some(v => v.barcode?.toLowerCase().includes(q)));
  }), [catalog, filter, search]);

  const handleScan = () => {
    const raw = scanRef.current?.value;
    const bc = normalizeBarcode(raw);
    if (!bc) return;

    let matched = false;
    for (const p of catalog) {
      let v = p.variants.find(x => normalizeBarcode(x.barcode) === bc);
      
      // Fallback: If barcode doesn't match, check if the scanned code matches the product SKU
      if (!v && normalizeBarcode(p.sku) === bc) {
        v = p.variants[0]; // Default to first variant if matched by SKU
      }

      if (!v) continue;
      matched = true;
      if (v.stock <= 0) {
        setScanError('Product found but out of stock');
        setTimeout(() => setScanError(''), 1800);
        scanRef.current.value = '';
        scanRef.current?.focus();
        break;
      }
      onAddToCart(p, v);
      setScanError('');
      scanRef.current.value = '';
      scanRef.current?.focus();
      break;
    }

    if (!matched) {
      setScanError('Barcode not recognized');
      setTimeout(() => setScanError(''), 1800);
      scanRef.current.value = '';
      scanRef.current?.focus();
    }
  };

  if (loading) return <div className="p-8 text-center text-slate-400">Loading catalog...</div>;

  return (
    <div className="flex flex-col h-full bg-slate-900 border-r border-slate-800">
      <div className="p-4 border-b border-slate-800 shrink-0 bg-slate-900 z-10 sticky top-0 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            <h2 className="text-xl font-bold text-white">Products</h2>
            <div className="hidden md:flex items-center gap-3 text-[10px] uppercase font-bold tracking-widest text-slate-500 bg-slate-800/50 px-3 py-1.5 rounded-full border border-slate-700/50">
              <span className="flex items-center gap-1"><kbd className="text-indigo-400">F2</kbd> Scan</span>
              <span className="w-px h-2 bg-slate-700"></span>
              <span className="flex items-center gap-1"><kbd className="text-indigo-400">F3</kbd> Search</span>
              <span className="w-px h-2 bg-slate-700"></span>
              <span className="flex items-center gap-1"><kbd className="text-indigo-400">F10</kbd> Pay</span>
            </div>
          </div>
          <button onClick={() => { setScanError(''); setScanMode(v => !v); }}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-all ${scanMode ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-400' : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-white'}`}>
            <ScanLine className="w-3.5 h-3.5" /> {scanMode ? 'Scanner ON' : 'Scanner (F2)'}
          </button>
        </div>
        {scanMode && (
          <div className="animate-fade-in rounded-xl bg-slate-900/70 border border-emerald-500/20 p-3">
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2 text-xs text-slate-300">
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 px-3 py-1 text-emerald-300">
                  <ScanLine className="w-3 h-3" /> Scanner ready
                </span>
                <span className="text-slate-500">Scan a barcode to add product directly to cart.</span>
              </div>
              {scanError && (
                <div className="text-[11px] text-rose-400 font-medium">{scanError}</div>
              )}
            </div>
            <input
              ref={scanRef}
              type="text"
              autoComplete="off"
              className="fixed -top-96 -left-96 w-0 h-0 opacity-0 border-none outline-none"
              onChange={(e) => {
                const val = e.target.value;
                if (scanTimeoutRef.current) clearTimeout(scanTimeoutRef.current);
                // Wait 400ms to allow slow barcode scanners to finish typing before submitting
                scanTimeoutRef.current = setTimeout(() => {
                  handleScan();
                  scanTimeoutRef.current = null;
                }, 400);
              }}
              onKeyPress={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (scanTimeoutRef.current) { clearTimeout(scanTimeoutRef.current); scanTimeoutRef.current = null; }
                  handleScan();
                }
              }}
            />
          </div>
        )}
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
          <input ref={searchRef} type="text" placeholder="Search products, SKU... (F3)" value={search} onChange={e => setSearch(e.target.value)}
            className="w-full bg-slate-800 border border-slate-700 rounded-xl py-2.5 pl-10 pr-4 text-sm text-slate-200 focus:outline-none focus:border-indigo-500" />
        </div>
        <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-thin scrollbar-thumb-slate-700">
          {categories.map(cat => (
            <button key={cat} onClick={() => setFilter(cat)}
              className={`px-4 py-2 rounded-lg text-sm font-medium whitespace-nowrap border ${filter === cat ? 'bg-indigo-500/20 border-indigo-500/50 text-indigo-300' : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700/80 hover:text-white'}`}>
              {cat}
            </button>
          ))}
        </div>
      </div>
      <div className="flex-1 overflow-y-auto p-4">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-64 text-slate-500">
            <Search className="w-10 h-10 mb-3 opacity-30" /><p className="text-sm">No products found</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-4">
            {filtered.map(product => (
              <ProductCard key={product.id} product={product} onAddToCart={onAddToCart} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
