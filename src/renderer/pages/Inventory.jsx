import React, { useState, useEffect } from 'react';
import { Plus, Search, Package, AlertTriangle, MoreVertical, Edit2, Trash2, Filter } from 'lucide-react';
import DataTable from '../components/DataTable';
import ProductModal from '../components/inventory/ProductModal';
import Toast from '../components/Toast';

export default function Inventory() {
  const [products, setProducts] = useState([]);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [stockFilter, setStockFilter] = useState('All');
  const [showFilters, setShowFilters] = useState(false);

  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [activeProduct, setActiveProduct] = useState(null);
  const [toast, setToast] = useState(null);
  const [deleteId, setDeleteId] = useState(null);
  const [inventoryValue, setInventoryValue] = useState(null);

  const loadProducts = async () => {
    setLoading(true);
    if (window.api?.posGetCatalog) {
      const res = await window.api.posGetCatalog();
      if (res.success) setProducts(res.data);
    }

    // Load inventory value
    if (window.api?.posGetInventoryValue) {
      const invRes = await window.api.posGetInventoryValue();
      if (invRes.success) {
        setInventoryValue(invRes.data);
      }
    }

    setLoading(false);
  };

  useEffect(() => {
    loadProducts();
  }, []);

  const handleAdd = () => {
    setActiveProduct(null);
    setShowModal(true);
  };

  const handleEdit = (product) => {
    setActiveProduct(product);
    setShowModal(true);
  };

  const handleDelete = (id) => setDeleteId(id);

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

  const categories = ['All', ...new Set(products.map(p => p.category))];

  const filtered = products.filter(p => {
    const matchesSearch = p.name.toLowerCase().includes(search.toLowerCase()) ||
      (p.sku || '').toLowerCase().includes(search.toLowerCase()) ||
      (p.category || '').toLowerCase().includes(search.toLowerCase()) ||
      p.variants.some(v => v.barcode?.toLowerCase().includes(search.toLowerCase()));
    
    const matchesCategory = categoryFilter === 'All' || p.category === categoryFilter;
    
    const totalStock = p.variants.reduce((acc, v) => acc + v.stock, 0);
    const matchesStock = stockFilter === 'All' || 
      (stockFilter === 'Low' && p.variants.some(v => v.stock <= 5 && v.stock > 0)) ||
      (stockFilter === 'Out' && p.variants.every(v => v.stock === 0));

    return matchesSearch && matchesCategory && matchesStock;
  });

  const stats = {
    total: products.length,
    lowStock: products.filter(p => p.variants.some(v => v.stock <= 5 && v.stock > 0)).length,
    outOfStock: products.filter(p => p.variants.every(v => v.stock === 0)).length
  };

  const columns = [
    { 
      key: 'name', 
      label: 'Product Info', 
      render: (val, row) => (
        <div className="flex flex-col">
          <span className="font-bold text-slate-100">{val}</span>
          <span className="text-[10px] text-slate-500 uppercase tracking-widest">{row.sku}</span>
        </div>
      )
    },
    { key: 'category', label: 'Category' },
    { 
      key: 'variants', 
      label: 'Variants', 
      render: (variants) => {
        const isDefault = variants.length === 1 && variants[0].size === 'Default' && variants[0].color === 'Default';
        if (isDefault) {
          return (
            <span className="text-[9px] font-bold text-slate-500 uppercase tracking-widest px-2 py-0.5 bg-slate-800/50 border border-slate-700/50 rounded">
              No Variants
            </span>
          );
        }
        return (
          <div className="flex gap-1 flex-wrap">
            {variants.map((v, i) => (
              <span key={i} className="px-1.5 py-0.5 bg-slate-800 border border-slate-700 rounded text-[9px] font-bold text-slate-400">
                {v.size} / {v.color}
              </span>
            ))}
          </div>
        );
      }
    },
    { 
      key: 'stock', 
      label: 'Total Stock',
      align: 'right',
      render: (_, row) => {
        const total = row.variants.reduce((acc, v) => acc + v.stock, 0);
        const hasLow = row.variants.some(v => v.stock <= 5);
        return (
          <div className="flex items-center justify-end gap-2">
            {hasLow && <AlertTriangle className="w-3 h-3 text-amber-500" />}
            <span className={total <= 5 ? 'text-amber-500 font-bold' : ''}>{total}</span>
          </div>
        );
      }
    },
    {
      key: 'inventory_value',
      label: 'Inv. Value',
      align: 'right',
      render: (_, row) => {
        const totalValue = row.variants.reduce((acc, v) => acc + ((v.cost_price || 0) * v.stock), 0);
        const valueRupees = (totalValue / 100).toFixed(2);
        return <span className="text-emerald-400 font-bold">Rs. {valueRupees}</span>;
      }
    },
    {
      key: 'actions',
      label: '',
      align: 'right',
      render: (_, row) => (
        <div className="flex justify-end gap-2">
          <button onClick={() => handleEdit(row)} className="p-1.5 hover:bg-slate-700 rounded-md text-slate-400 hover:text-white transition-colors">
            <Edit2 className="w-3.5 h-3.5" />
          </button>
          <button onClick={() => handleDelete(row.id)} className="p-1.5 hover:bg-slate-700 rounded-md text-slate-400 hover:text-red-400 transition-colors">
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      )
    }
  ];

  return (
    <div className="flex flex-col h-full bg-slate-900 overflow-hidden px-8 py-6">
      {toast && <Toast type={toast.type} message={toast.message} onClose={() => setToast(null)} />}

      {/* Delete confirmation modal */}
      {deleteId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="bg-slate-800 border border-slate-700 rounded-2xl p-6 max-w-sm w-full mx-4 space-y-4 shadow-2xl">
            <p className="text-white font-bold text-lg">Delete this product?</p>
            <p className="text-slate-400 text-sm">All variants will be deactivated. This cannot be undone.</p>
            <div className="flex gap-3 justify-end pt-2">
              <button onClick={() => setDeleteId(null)} className="px-4 py-2 text-slate-400 hover:text-white font-medium transition-colors">Cancel</button>
              <button onClick={confirmDelete} className="px-5 py-2 bg-red-600 hover:bg-red-500 text-white rounded-xl font-bold transition-all active:scale-95">Delete</button>
            </div>
          </div>
        </div>
      )}
      
      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-8">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <Package className="w-6 h-6 text-brand-500" />
            Inventory Management
          </h1>
          <p className="text-slate-400 text-sm">Manage your product catalog and variants</p>
        </div>
        <button 
          onClick={handleAdd}
          className="bg-brand-600 hover:bg-brand-500 text-white px-5 py-2.5 rounded-xl font-bold flex items-center gap-2 transition-all shadow-lg shadow-brand-600/20 active:scale-95"
        >
          <Plus className="w-5 h-5" /> Add Product
        </button>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
        <div className="bg-slate-800/50 border border-slate-700/50 p-5 rounded-2xl shadow-md">
          <p className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-1">Total SKU (s)</p>
          <p className="text-3xl font-bold text-white">{products.length}</p>
        </div>
        <div className="bg-slate-800/50 border border-slate-700/50 p-5 rounded-2xl shadow-md">
          <p className="text-xs font-bold text-amber-500/80 uppercase tracking-widest mb-1">Low Stock Products</p>
          <p className="text-3xl font-bold text-amber-500">{stats.lowStock}</p>
        </div>
        <div className="bg-slate-800/50 border border-slate-700/50 p-5 rounded-2xl shadow-md">
          <p className="text-xs font-bold text-red-500/80 uppercase tracking-widest mb-1">Out of Stock</p>
          <p className="text-3xl font-bold text-red-500">{stats.outOfStock}</p>
        </div>
        {inventoryValue && (
          <div className="bg-emerald-500/10 border border-emerald-500/20 p-5 rounded-2xl shadow-md">
            <p className="text-xs font-bold text-emerald-500/80 uppercase tracking-widest mb-1">Inventory Value</p>
            <p className="text-3xl font-bold text-emerald-400">Rs. {inventoryValue.totalValueRupees}</p>
            <p className="text-[10px] text-emerald-500/60 mt-1">{inventoryValue.totalItems} items in stock</p>
          </div>
        )}
      </div>

      {/* Toolbar */}
      <div className="flex flex-col gap-4 mb-6">
        <div className="flex flex-col md:flex-row gap-4">
          <div className="relative flex-1">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
            <input 
              type="text" 
              placeholder="Search by name, SKU or category..." 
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
          <div className="flex flex-wrap gap-4 p-4 bg-slate-800/50 border border-slate-700 rounded-xl animate-in slide-in-from-top-2 duration-200">
            <div className="space-y-1.5">
              <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Category</label>
              <select 
                value={categoryFilter} 
                onChange={e => setCategoryFilter(e.target.value)}
                className="bg-slate-900 border border-slate-700 text-slate-200 text-xs rounded-lg px-3 py-2 focus:outline-none focus:border-indigo-500"
              >
                {categories.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-widest ml-1">Stock Status</label>
              <select 
                value={stockFilter} 
                onChange={e => setStockFilter(e.target.value)}
                className="bg-slate-900 border border-slate-700 text-slate-200 text-xs rounded-lg px-3 py-2 focus:outline-none focus:border-indigo-500"
              >
                <option value="All">All Items</option>
                <option value="Low">Low Stock (≤5)</option>
                <option value="Out">Out of Stock (0)</option>
              </select>
            </div>
            <button 
              onClick={() => { setCategoryFilter('All'); setStockFilter('All'); setSearch(''); }}
              className="mt-auto px-4 py-2 text-[10px] font-bold text-slate-500 hover:text-red-400 uppercase tracking-widest transition-colors"
            >
              Reset Filters
            </button>
          </div>
        )}
      </div>

      {/* Table Area */}
      <div className="flex-1 min-h-0 bg-slate-800/30 rounded-2xl border border-slate-800 p-2 overflow-hidden">
        <div className="h-full overflow-y-auto pr-2 custom-scrollbar">
           <DataTable 
             columns={columns} 
             data={filtered} 
             loading={loading}
             pageSize={50}
             emptyMsg="No products found."
           />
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
    </div>
  );
}
