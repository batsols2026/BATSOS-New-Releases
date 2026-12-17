import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Search, ScanLine } from 'lucide-react';
import { formatPKR, formatQty } from '../../utils/formatPKR';
import { normalizeBarcode } from '../../utils/barcodeGenerator';
import { isSingleItem, optionLabels } from '../../utils/variantLabel';

const isUnset = (v) => !v || v === 'Default' || v === 'N/A';

const ProductCard = React.memo(function ProductCard({ product, onAddToCart }) {
  const single = isSingleItem(product);
  const unitSuffix = product.unit && product.unit !== 'pcs' ? ` / ${product.unit}` : '';
  const lowAt = product.reorder_level ?? 5;
  const labels = optionLabels(product);

  // Group by option 2 (if used) so each group shows its option-1 rows
  const groups = useMemo(() => product.variants.reduce((acc, v) => {
    const key = isUnset(v.color) ? '' : v.color;
    if (!acc[key]) acc[key] = [];
    acc[key].push(v);
    return acc;
  }, {}), [product.variants]);
  const groupKeys = useMemo(() => Object.keys(groups), [groups]);
  const [selectedGroup, setSelectedGroup] = useState(groupKeys[0] ?? '');

  useEffect(() => {
    if (!groupKeys.includes(selectedGroup)) setSelectedGroup(groupKeys[0] ?? '');
  }, [groupKeys, selectedGroup]);

  const currentVariants = single ? product.variants : (groups[selectedGroup] || []);

  const stockHint = (v) => {
    if (v.stock <= 0) return <span className="text-[9px] text-red-400 font-bold uppercase shrink-0">Out</span>;
    if (v.stock <= lowAt) return <span className="text-[9px] text-amber-500 font-bold shrink-0">{formatQty(v.stock)} left</span>;
    return null;
  };

  return (
    <div className="min-w-0 bg-slate-800/40 rounded-xl p-3 flex flex-col gap-2 border border-slate-700/50 hover:border-slate-600 transition-colors">
      <div className="min-w-0">
        <div className="flex items-center gap-1.5 min-w-0">
          {product.sku && <span className="text-[10px] font-semibold text-indigo-400 truncate min-w-0" title={product.sku}>{product.sku}</span>}
          {product.category && (
            <span className="ml-auto text-[9px] px-1.5 py-0.5 rounded bg-slate-700 text-slate-400 font-medium truncate max-w-[55%] shrink-0" title={product.category}>{product.category}</span>
          )}
        </div>
        <h3 className="text-sm font-medium text-slate-200 line-clamp-2 mt-1 break-words" title={product.name}>{product.name}</h3>
        {single && (
          <p className={`text-[10px] font-bold mt-0.5 ${product.variants[0].stock <= 0 ? 'text-red-400' : product.variants[0].stock <= lowAt ? 'text-amber-500' : 'text-slate-500'}`}>
            {product.variants[0].stock <= 0 ? 'Out of stock' : `${formatQty(product.variants[0].stock)}${unitSuffix ? ` ${product.unit}` : ''} in stock`}
          </p>
        )}
      </div>

      {!single && groupKeys.length > 1 && (
        <div className="flex flex-wrap gap-1" title={labels.dim2}>
          {groupKeys.map(key => (
            <button
              key={key || 'none'}
              onClick={() => setSelectedGroup(key)}
              className={`max-w-full truncate px-2 py-0.5 rounded-md text-[10px] font-semibold border transition-all ${
                selectedGroup === key ? 'bg-indigo-500/20 border-indigo-500/60 text-indigo-200' : 'bg-slate-900/60 border-slate-700 text-slate-400 hover:text-slate-200'
              }`}
            >
              {key || '-'}
            </button>
          ))}
        </div>
      )}

      <div className="mt-auto space-y-1.5">
        {currentVariants.map(variant => {
          const oos = variant.stock <= 0;
          const label = single ? (oos ? 'Out' : 'Add') : (isUnset(variant.size) ? (selectedGroup || 'Item') : variant.size);
          return (
            <button
              key={variant.id}
              onClick={() => !oos && onAddToCart(product, variant)}
              disabled={oos}
              title={oos ? 'Out of stock' : `Add ${product.name}${single ? '' : ` (${label})`}`}
              className={`w-full min-w-0 text-left px-2 py-1.5 border rounded-lg transition-all group flex items-center gap-2 ${
                oos
                  ? 'bg-slate-900/30 border-slate-800 opacity-40 cursor-not-allowed'
                  : 'bg-slate-900/60 hover:bg-indigo-500/20 hover:border-indigo-500/50 border-slate-700/50'
              }`}
            >
              <span className={`min-w-0 truncate text-[11px] font-bold ${single ? 'text-slate-400' : 'text-indigo-300 group-hover:text-white'}`}>{label}</span>
              {!single && stockHint(variant)}
              <span className="ml-auto text-[11px] font-bold text-slate-200 whitespace-nowrap shrink-0">
                {formatPKR(variant.price)}<span className="text-slate-500 font-medium">{unitSuffix}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
});

export default function ProductGrid({ onAddToCart, catalog, loading, toolbar }) {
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

  const categories = useMemo(() => ['All', ...new Set(catalog.map(p => p.category).filter(Boolean))], [catalog]);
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
      if (!v && normalizeBarcode(p.sku) === bc) v = p.variants[0];
      if (!v) continue;
      matched = true;
      if (v.stock <= 0) {
        setScanError('Product found but out of stock');
        setTimeout(() => setScanError(''), 1800);
      } else {
        onAddToCart(p, v);
        setScanError('');
      }
      break;
    }

    if (!matched) {
      setScanError('Barcode not recognized');
      setTimeout(() => setScanError(''), 1800);
    }
    if (scanRef.current) {
      scanRef.current.value = '';
      scanRef.current.focus();
    }
  };

  if (loading) return <div className="p-8 text-center text-slate-400">Loading catalog...</div>;

  return (
    <div className="flex flex-col h-full min-w-0 bg-slate-900 border-r border-slate-800">
      <div className="p-4 border-b border-slate-800 shrink-0 bg-slate-900 z-10 sticky top-0 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-3 min-w-0">
            <h2 className="text-xl font-bold text-white">Products</h2>
            <div className="hidden 2xl:flex items-center gap-3 text-[10px] uppercase font-bold tracking-widest text-slate-500 bg-slate-800/50 px-3 py-1.5 rounded-full border border-slate-700/50">
              <span className="flex items-center gap-1"><kbd className="text-indigo-400">F2</kbd> Scan</span>
              <span className="w-px h-2 bg-slate-700"></span>
              <span className="flex items-center gap-1"><kbd className="text-indigo-400">F3</kbd> Search</span>
              <span className="w-px h-2 bg-slate-700"></span>
              <span className="flex items-center gap-1"><kbd className="text-indigo-400">F10</kbd> Pay</span>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {toolbar}
            <button onClick={() => { setScanError(''); setScanMode(v => !v); }}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-all ${scanMode ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-400' : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-white'}`}>
              <ScanLine className="w-3.5 h-3.5" /> {scanMode ? 'Scanner ON' : 'Scan (F2)'}
            </button>
          </div>
        </div>
        {scanMode && (
          <div className="animate-fade-in rounded-xl bg-slate-900/70 border border-emerald-500/20 p-3">
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2 text-xs text-slate-300 flex-wrap">
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 px-3 py-1 text-emerald-300">
                  <ScanLine className="w-3 h-3" /> Scanner ready
                </span>
                <span className="text-slate-500">Scan a barcode to add it to the cart.</span>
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
              onChange={() => {
                if (scanTimeoutRef.current) clearTimeout(scanTimeoutRef.current);
                // Wait 400ms to allow slow barcode scanners to finish typing before submitting
                scanTimeoutRef.current = setTimeout(() => {
                  handleScan();
                  scanTimeoutRef.current = null;
                }, 400);
              }}
              onKeyDown={(e) => {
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
          <input ref={searchRef} type="text" placeholder="Search products, SKU, barcode... (F3)" value={search} onChange={e => setSearch(e.target.value)}
            className="w-full bg-slate-800 border border-slate-700 rounded-xl py-2.5 pl-10 pr-4 text-sm text-slate-200 focus:outline-none focus:border-indigo-500" />
        </div>
        <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-thin scrollbar-thumb-slate-700">
          {categories.map(cat => (
            <button key={cat} onClick={() => setFilter(cat)}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium whitespace-nowrap border ${filter === cat ? 'bg-indigo-500/20 border-indigo-500/50 text-indigo-300' : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700/80 hover:text-white'}`}>
              {cat}
            </button>
          ))}
        </div>
      </div>
      <div className="flex-1 overflow-y-auto p-3">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-64 text-slate-500">
            <Search className="w-10 h-10 mb-3 opacity-30" /><p className="text-sm">No products found</p>
          </div>
        ) : (
          <div className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(11.5rem,1fr))]">
            {filtered.map(product => (
              <ProductCard key={product.id} product={product} onAddToCart={onAddToCart} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
