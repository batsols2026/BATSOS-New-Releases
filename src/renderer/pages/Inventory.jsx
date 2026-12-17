import React, { useState, useEffect } from 'react';
import { Plus, Search, Package, AlertTriangle, Edit2, Trash2, Filter, SlidersHorizontal, History } from 'lucide-react';
import DataTable from '../components/DataTable';
import ProductModal from '../components/inventory/ProductModal';
import StockAdjustModal from '../components/inventory/StockAdjustModal';
import StockHistoryDrawer from '../components/inventory/StockHistoryDrawer';
import Toast from '../components/Toast';
import { useAuth } from '../context/AuthContext';
import { formatPKR, formatQty } from '../utils/formatPKR';
import { variantLabel, isSingleItem } from '../utils/variantLabel';

const totalStock = (p) => Math.round(p.variants.reduce((acc, v) => acc + (Number(v.stock) || 0), 0) * 1000) / 1000;
const isOut = (p) => p.variants.every(v => v.stock <= 0);
const isLow = (p) => !isOut(p) && p.variants.some(v => v.stock > 0 && v.stock <= (p.reorder_level ?? 5));

export default function Inventory() {
  const { can } = useAuth();
  const canManage = can('manage_products');
  const canAdjust = can('adjust_stock');
  const canSeeCost = can('view_cost_profit');

  const [products, setProducts] = useState([]);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [stockFilter, setStockFilter] = useState('All');
  const [showFilters, setShowFilters] = useState(false);

  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [activeProduct, setActiveProduct] = useState(null);
  const [adjustProduct, setAdjustProduct] = useState(null);
  const [historyProduct, setHistoryProduct] = useState(null);
  const [toast, setToast] = useState(null);
  const [deleteId, setDeleteId] = useState(null);
  const [inventoryValue, setInventoryValue] = useState(null);

  const loadProducts = async () => {
    setLoading(true);
    if (window.api?.posGetCatalog) {
      const res = await window.api.posGetCatalog();
      if (res.success) setProducts(res.data);
    }
    if (window.api?.posGetInventoryValue) {
      const invRes = await window.api.posGetInventoryValue();
      if (invRes.success) setInventoryValue(invRes.data);
    }
    setLoading(false);
  };

  useEffect(() => {
    loadProducts();
  }, []);

  const confirmDelete = async () => {
    const res = await window.api.posDeleteProduct(deleteId);
    setDeleteId(null);
    if (res.success) {
      setToast({ type: 'success', message: 'Product deleted' });
      loadProducts();
    } else {
      setToast({ type: 'error', message: res.error });
    }
  };

  const categories = ['All', ...new Set(products.map(p => p.category).filter(Boolean))];

  const filtered = products.filter(p => {
    const q = search.toLowerCase();
    const matchesSearch = !q || p.name.toLowerCase().includes(q) ||
      (p.sku || '').toLowerCase().includes(q) ||
      (p.category || '').toLowerCase().includes(q) ||
      p.variants.some(v => v.barcode?.toLowerCase().includes(q));
    const matchesCategory = categoryFilter === 'All' || p.category === categoryFilter;
    const matchesStock = stockFilter === 'All' || (stockFilter === 'Low' && isLow(p)) || (stockFilter === 'Out' && isOut(p));
    return matchesSearch && matchesCategory && matchesStock;
  });

  const stats = {
    lowStock: products.filter(isLow).length,
    outOfStock: products.filter(isOut).length,
    variants: products.reduce((s, p) => s + p.variants.length, 0),
  };

  const columns = [
    {
      key: 'name',
      label: 'Product',
      render: (val, row) => (
        <div className="flex flex-col min-w-0">
          <span className="font-bold text-slate-100 truncate">{val}</span>
          <span className="text-[10px] text-slate-500 uppercase tracking-widest truncate">{row.sku || '-'}{row.unit && row.unit !== 'pcs' ? ` - per ${row.unit}` : ''}</span>
        </div>
      )
    },
    { key: 'category', label: 'Category' },
    {
      key: 'variants',
      label: 'Versions',
      render: (variants, row) => {
        if (isSingleItem(row)) {
          return <span className="text-[9px] font-bold text-slate-500 uppercase tracking-widest px-2 py-0.5 bg-slate-800/50 border border-slate-700/50 rounded">Single item</span>;
        }
        return (
          <div className="flex gap-1 flex-wrap max-w-xs">
            {variants.slice(0, 8).map(v => (
              <span key={v.id} className={`px-1.5 py-0.5 border rounded text-[9px] font-bold ${v.stock <= 0 ? 'bg-red-500/10 border-red-500/20 text-red-300' : 'bg-slate-800 border-slate-700 text-slate-400'}`}>
                {variantLabel(v)} ({formatQty(v.stock)})
              </span>
            ))}
            {variants.length > 8 && <span className="text-[9px] text-slate-500">+{variants.length - 8} more</span>}
          </div>
        );
      }
    },
    {
      key: 'stock',
      label: 'Total Stock',
      align: 'right',
      render: (_, row) => {
        const total = totalStock(row);
        const out = isOut(row);
        const low = isLow(row);
        return (
          <div className="flex items-center justify-end gap-2">
            {(low || out) && <AlertTriangle className={`w-3 h-3 ${out ? 'text-red-500' : 'text-amber-500'}`} />}
            <span className={out ? 'text-red-400 font-bold' : low ? 'text-amber-500 font-bold' : ''}>{formatQty(total)}</span>
          </div>
        );
      }
    },
    ...(canSeeCost ? [{
      key: 'inventory_value',
      label: 'Cost Value',
      align: 'right',
      render: (_, row) => {
        const value = row.variants.reduce((acc, v) => acc + (v.stock > 0 ? (v.cost_price || 0) * v.stock : 0), 0);
        return <span className="text-emerald-400 font-bold">{formatPKR(Math.round(value))}</span>;
      }
    }] : []),
    {
      key: 'actions',
      label: '',
      align: 'right',
      render: (_, row) => (
        <div className="flex justify-end gap-1">
          <button onClick={() => setHistoryProduct(row)} title="Stock history" className="p-1.5 hover:bg-slate-700 rounded-md text-slate-400 hover:text-white transition-colors">
            <History className="w-3.5 h-3.5" />
          </button>
          {canAdjust && (
            <button onClick={() => setAdjustProduct(row)} title="Adjust stock" className="p-1.5 hover:bg-slate-700 rounded-md text-slate-400 hover:text-white transition-colors">
              <SlidersHorizontal className="w-3.5 h-3.5" />
            </button>
          )}
          {canManage && (
            <>
              <button onClick={() => { setActiveProduct(row); setShowModal(true); }} title="Edit" className="p-1.5 hover:bg-slate-700 rounded-md text-slate-400 hover:text-white transition-colors">
                <Edit2 className="w-3.5 h-3.5" />
              </button>
              <button onClick={() => setDeleteId(row.id)} title="Delete" className="p-1.5 hover:bg-slate-700 rounded-md text-slate-400 hover:text-red-400 transition-colors">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>
      )
    }
  ];

  const statCard = (label, value, sub, cls = 'text-white', box = 'bg-slate-800/50 border-slate-700/50') => (
    <div className={`border p-4 rounded-2xl shadow-md min-w-0 ${box}`}>
      <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-1 truncate">{label}</p>
      <p className={`text-2xl font-bold truncate ${cls}`}>{value}</p>
      {sub && <p className="text-[10px] text-slate-500 mt-1 truncate">{sub}</p>}
    </div>
  );

  return (
    <div className="flex flex-col h-full bg-slate-900 overflow-hidden px-4 xl:px-8 py-6">
      {toast && <Toast type={toast.type} message={toast.message} onClose={() => setToast(null)} />}

      {deleteId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="bg-slate-800 border border-slate-700 rounded-2xl p-6 max-w-sm w-full mx-4 space-y-4 shadow-2xl">
            <p className="text-white font-bold text-lg">Delete this product?</p>
            <p className="text-slate-400 text-sm">It will be removed from the register and inventory. Past sales are kept.</p>
            <div className="flex gap-3 justify-end pt-2">
              <button onClick={() => setDeleteId(null)} className="px-4 py-2 text-slate-400 hover:text-white font-medium transition-colors">Cancel</button>
              <button onClick={confirmDelete} className="px-5 py-2 bg-red-600 hover:bg-red-500 text-white rounded-xl font-bold transition-all active:scale-95">Delete</button>
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <Package className="w-6 h-6 text-brand-500" />
            Inventory
          </h1>
          <p className="text-slate-400 text-sm">Products, stock levels and stock movements</p>
        </div>
        {canManage && (
          <button
            onClick={() => { setActiveProduct(null); setShowModal(true); }}
            className="bg-brand-600 hover:bg-brand-500 text-white px-5 py-2.5 rounded-xl font-bold flex items-center gap-2 transition-all shadow-lg shadow-brand-600/20 active:scale-95"
          >
            <Plus className="w-5 h-5" /> Add Product
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6 gap-4 mb-6">
        {statCard('Products', products.length, `${stats.variants} SKUs / versions`)}
        {statCard('Units in Stock', formatQty(inventoryValue?.totalItems ?? 0))}
        {statCard('Low Stock', stats.lowStock, 'at or below alert level', 'text-amber-500')}
        {statCard('Out of Stock', stats.outOfStock, 'every version at zero', 'text-red-500')}
        {canSeeCost && statCard('Stock Value (cost)', formatPKR(inventoryValue?.costValue ?? 0),
          inventoryValue?.missingCost ? `${inventoryValue.missingCost} item(s) have no cost price` : 'cost price x quantity', 'text-emerald-400', 'bg-emerald-500/10 border-emerald-500/20')}
        {statCard('Stock Value (retail)', formatPKR(inventoryValue?.retailValue ?? 0),
          canSeeCost ? `potential profit ${formatPKR(inventoryValue?.potentialProfit ?? 0)}` : 'selling price x quantity', 'text-indigo-300')}
      </div>

      <div className="flex flex-col gap-4 mb-4">
        <div className="flex flex-col md:flex-row gap-4">
          <div className="relative flex-1">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
            <input
              type="text"
              placeholder="Search by name, SKU, barcode or category..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full bg-slate-800 border border-slate-700 rounded-xl py-3 pl-11 pr-4 text-slate-200 focus:outline-none focus:border-brand-500 transition-colors"
            />
          </div>
          <button
            onClick={() => setShowFilters(!showFilters)}
            className={`px-5 py-3 border rounded-xl font-bold flex items-center gap-2 transition-all ${showFilters ? 'bg-indigo-600 border-indigo-500 text-white' : 'bg-slate-800 border-slate-700 text-slate-400 hover:bg-slate-700'}`}
          >
            <Filter className="w-4 h-4" /> {showFilters ? 'Hide Filters' : 'Filters'}
          </button>
        </div>

        {showFilters && (
          <div className="flex flex-wrap gap-4 p-4 bg-slate-800/50 border border-slate-700 rounded-xl">
            <div className="space-y-1.5">
              <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Category</label>
              <select value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)}
                className="bg-slate-900 border border-slate-700 text-slate-200 text-xs rounded-lg px-3 py-2 focus:outline-none focus:border-indigo-500">
                {categories.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Stock Status</label>
              <select value={stockFilter} onChange={e => setStockFilter(e.target.value)}
                className="bg-slate-900 border border-slate-700 text-slate-200 text-xs rounded-lg px-3 py-2 focus:outline-none focus:border-indigo-500">
                <option value="All">All Items</option>
                <option value="Low">Low Stock</option>
                <option value="Out">Out of Stock</option>
              </select>
            </div>
            <button onClick={() => { setCategoryFilter('All'); setStockFilter('All'); setSearch(''); }}
              className="mt-auto px-4 py-2 text-[10px] font-bold text-slate-500 hover:text-red-400 uppercase tracking-widest transition-colors">
              Reset Filters
            </button>
          </div>
        )}
      </div>

      <div className="flex-1 min-h-0 bg-slate-800/30 rounded-2xl border border-slate-800 p-2 overflow-hidden">
        <div className="h-full overflow-auto pr-2 custom-scrollbar">
          <DataTable columns={columns} data={filtered} loading={loading} pageSize={50} emptyMsg="No products found." />
        </div>
      </div>

      {showModal && (
        <ProductModal
          product={activeProduct}
          onClose={() => setShowModal(false)}
          onSaved={() => {
            setShowModal(false);
            loadProducts();
            setToast({ type: 'success', message: 'Product saved successfully' });
          }}
        />
      )}
      {adjustProduct && (
        <StockAdjustModal
          product={adjustProduct}
          onClose={() => setAdjustProduct(null)}
          onSaved={() => { setAdjustProduct(null); loadProducts(); setToast({ type: 'success', message: 'Stock updated' }); }}
        />
      )}
      {historyProduct && <StockHistoryDrawer product={historyProduct} onClose={() => setHistoryProduct(null)} />}
    </div>
  );
}
