import React, { useState } from 'react';
import { Store, User, Tag, Percent, Check, ChevronRight, ChevronLeft, Plus, X, Delete, Building2, ToggleLeft, ToggleRight, Key, AlertTriangle, Loader } from 'lucide-react';
import { BatposWordmark } from '../components/BatposLogo';

const BUSINESS_TYPES = [
  { id: 'retail',      label: 'Retail / Clothing', emoji: '🛍️', desc: 'Clothing, boutiques, merchandise', customerTerm: 'Customer',
    categories: ['Shirts','Trousers','Jeans','T-Shirts','Shalwar Kameez','Jackets','Suits','Kurtis','Waistcoats','Kids Wear','Accessories','Fabric'] },
  { id: 'electronics', label: 'Electronics / Tech',  emoji: '📱', desc: 'Mobile shops, computer stores', customerTerm: 'Customer',
    categories: ['Mobiles','Accessories','Laptops','Tablets','Cables & Chargers','Cases & Covers','Earphones','Smart Watches'] },
  { id: 'grocery',     label: 'Grocery / General',  emoji: '🛒', desc: 'Kiryana, supermarkets, general stores', customerTerm: 'Customer',
    categories: ['Dairy','Vegetables & Fruits','Bakery','Beverages','Snacks','Cleaning Supplies','Personal Care','Frozen Foods'] },
  { id: 'hardware',    label: 'Hardware / Building', emoji: '🔨', desc: 'Hardware stores, building materials, tools', customerTerm: 'Customer',
    categories: ['Power Tools','Hand Tools','Building Materials','Paints & Varnish','Fasteners','Plumbing','Electrical','Safety Equipment'] },
  { id: 'stationery',  label: 'Books / Stationery',  emoji: '📚', desc: 'Bookstores, stationery shops, printing', customerTerm: 'Customer',
    categories: ['Books','Notebooks','Pens & Pencils','Paper','Envelopes','Folders','Art Supplies','School Supplies'] },
  { id: 'footwear',    label: 'Footwear / Shoes',    emoji: '👟', desc: 'Shoe stores, footwear retailers', customerTerm: 'Customer',
    categories: ['Formal Shoes','Casual Shoes','Sports Shoes','Sandals','Boots','Kids Footwear','Socks','Shoe Accessories'] },
  { id: 'restaurant',  label: 'Restaurant / Food',  emoji: '🍽️', desc: 'Restaurants, cafes, fast food, catering', customerTerm: 'Customer',
    categories: ['Biryani','Karahi','BBQ','Appetizers','Desserts','Beverages','Breads','Curries','Sandwiches','Pizzas'] },
  { id: 'pharmacy',    label: 'Pharmacy / Medical', emoji: '💊', desc: 'Drug stores, pharmacies, health supplies', customerTerm: 'Customer',
    categories: ['Medicines','Vitamins','First Aid','Health Supplements','Medical Devices','Personal Care','Syrup & Liquids'] },
  { id: 'salon',       label: 'Salon / Spa',        emoji: '💇', desc: 'Hair salons, beauty, spa, barber shops', customerTerm: 'Customer',
    categories: ['Haircut','Hair Coloring','Facial','Massage','Waxing','Manicure','Pedicure','Threading'] },
  { id: 'jewelry',     label: 'Jewelry / Gems',     emoji: '💍', desc: 'Jewelry stores, precious metals, gems', customerTerm: 'Customer',
    categories: ['Gold Jewelry','Silver Jewelry','Diamond','Rings','Necklaces','Bracelets','Earrings','Pendants'] },
  { id: 'auto',        label: 'Auto / Spare Parts', emoji: '🚗', desc: 'Car parts, motorcycle accessories, repair shop', customerTerm: 'Customer',
    categories: ['Engine Parts','Tires & Wheels','Batteries','Filters','Lights','Brakes','Interior','Exterior'] },
  { id: 'bakery',      label: 'Bakery / Confectionery', emoji: '🧁', desc: 'Bakeries, pastries, sweets, breads', customerTerm: 'Customer',
    categories: ['Breads','Cakes','Cookies','Pastries','Chocolates','Donuts','Cupcakes','Wedding Cakes'] },
  { id: 'cafe',        label: 'Café / Tea House',   emoji: '☕', desc: 'Coffee shops, tea houses, juice bars', customerTerm: 'Customer',
    categories: ['Coffee','Tea','Cold Drinks','Smoothies','Shakes','Pastries','Snacks','Desserts'] },
  { id: 'other',       label: 'Other / Custom',      emoji: '🏪', desc: 'Custom business type - configure your own', customerTerm: 'Customer',
    categories: ['General','Electronics','Clothing & Apparel','Food & Beverages','Health & Beauty','Home & Living','Stationery & Office','Toys & Games','Accessories','Miscellaneous'] },
];

const STEPS = [
  { label: 'Business', icon: Building2 },
  { label: 'Store',    icon: Store     },
  { label: 'Admin',    icon: User      },
  { label: 'Items',    icon: Tag       },
  { label: 'Tax',      icon: Percent   },
  { label: 'License',  icon: Key       },
];

const inp = 'w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-3 text-slate-200 focus:border-indigo-500 focus:outline-none transition-colors';

export default function SetupWizard({ onComplete }) {
  const [step, setStep] = useState(-1);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Step 0 — Business Type
  const [businessType, setBusinessType] = useState(null);
  const [allowCredit, setAllowCredit] = useState(true);
  const [allowPartialPayments, setAllowPartialPayments] = useState(true);

  // Step 1 — Store Info
  const [storeName, setStoreName] = useState('');
  const [address,   setAddress]   = useState('');
  const [phone,     setPhone]     = useState('');
  const [ntn,       setNtn]       = useState('');
  const [strn,      setStrn]      = useState('');
  const [province,  setProvince]  = useState('Punjab');
  const [receiptFooter, setReceiptFooter] = useState('Thank you for your business!');

  // Step 2 — Admin Account
  const [adminName,  setAdminName]  = useState('');
  const [pinStage,   setPinStage]   = useState('enter');
  const [adminPin,   setAdminPin]   = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [pinError,   setPinError]   = useState(false);

  // Step 3 — Categories
  const [selected,  setSelected]  = useState(new Set());
  const [customCat, setCustomCat] = useState('');
  const [extraCats, setExtraCats] = useState([]);

  // Step 4 — Tax Rates (Pakistan Standard: 16% cash, 5% card)
  const [cashTax, setCashTax] = useState(16);
  const [cardTax, setCardTax] = useState(5);

  // Step 5 — License Key
  const [licenseKey, setLicenseKey] = useState('');
  const [validatingLicense, setValidatingLicense] = useState(false);
  const [licenseError, setLicenseError] = useState('');
  const [licenseValidated, setLicenseValidated] = useState(false);

  /* ── PIN pad ── */
  const currentPin    = pinStage === 'enter' ? adminPin    : confirmPin;
  const setCurrentPin = pinStage === 'enter' ? setAdminPin : setConfirmPin;

  const handlePinKey = (num) => {
    if (currentPin.length < 4) {
      const next = currentPin + num;
      setCurrentPin(next);
      setPinError(false);

      if (next.length === 4) {
        if (pinStage === 'enter') {
          setTimeout(() => {
            setPinStage('confirm');
          }, 150);
        } else {
          if (next !== adminPin) {
            setPinError(true);
            setCurrentPin('');
            setPinStage('enter');
            setAdminPin('');
          } else {
            setPinError(false);
          }
        }
      }
    } else {
    }
  };
  const handlePinBackspace = () => { setCurrentPin(p => p.slice(0, -1)); setPinError(false); };
  const resetPin = () => { setAdminPin(''); setConfirmPin(''); setPinStage('enter'); setPinError(false); };

  /* ── Business type selection ── */
  const selectBusiness = (bt) => {
    setBusinessType(bt);
    setSelected(new Set(bt.categories));
    setExtraCats([]);
  };

  /* ── Navigation ── */
  const validateStep = () => {
    setError('');
    if (step === 0 && !businessType) { setError('Please select your business type.'); return false; }
    if (step === 1 && !storeName.trim()) { setError('Store name is required.'); return false; }
    if (step === 2) {
      if (!adminName.trim()) {
        setError('Enter your name for the admin account.');
        return false;
      }
      if (adminPin.length < 4) {
        setError('Enter and confirm a 4-digit PIN.');
        return false;
      }
      if (adminPin !== confirmPin) {
        setError('PINs do not match. Please re-enter.');
        return false;
      }
    }
    if (step === 5) {
      if (!licenseValidated) {
        setLicenseError('License must be validated before continuing. Click "Validate License Key" button.');
        return false;
      }
    }
    return true;
  };

  const next = () => {
    if (!validateStep()) return;
    if (step === STEPS.length - 1) handleFinish();
    else setStep(s => s + 1);
  };

  const back = () => { setError(''); setStep(s => s - 1); };

  /* ── Category helpers ── */
  const toggleCat = (cat) => {
    setSelected(prev => { const n = new Set(prev); n.has(cat) ? n.delete(cat) : n.add(cat); return n; });
  };
  const addCustomCat = () => {
    const cat = customCat.trim();
    if (!cat) return;
    const allCurrent = [...(businessType?.categories || []), ...extraCats];
    if (allCurrent.some(c => c.toLowerCase() === cat.toLowerCase())) { setCustomCat(''); return; }
    setExtraCats(prev => [...prev, cat]);
    setSelected(prev => new Set([...prev, cat]));
    setCustomCat('');
  };
  const removeExtra = (cat) => {
    setExtraCats(prev => prev.filter(c => c !== cat));
    setSelected(prev => { const n = new Set(prev); n.delete(cat); return n; });
  };

  /* ── Finish ── */
  const handleFinish = async () => {
    setSaving(true);
    setError('');
    try {
      const allCats = [...(businessType?.categories || []).filter(c => selected.has(c)), ...extraCats.filter(c => selected.has(c))];
      const res = await window.api.setupComplete({
        storeName: storeName.trim(),
        address:   address.trim(),
        phone:     phone.trim(),
        ntn:       ntn.trim(),
        strn:      strn.trim(),
        province,
        adminName: adminName.trim(),
        adminPin,
        categories:   allCats,
        cashTaxRate:  cashTax,
        cardTaxRate:  cardTax,
        businessType: businessType?.id || 'retail',
        allowCredit,
        allowPartialPayments,
        customerTerm: businessType?.customerTerm || 'Customer',
        receiptFooter: receiptFooter.trim(),
      });
      setSaving(false);
      if (res?.success) {
        onComplete();
      } else {
        const errorMsg = res?.error || 'Setup failed. Please try again.';
        setError(errorMsg);
      }
    } catch (e) {
      setSaving(false);
      setError(`Setup error: ${e.message || 'Unknown error'}`);
    }
  };

  /* ── Render helpers ── */
  const PinDots = ({ pin, hasError }) => (
    <div className="flex justify-center gap-4 mb-6">
      {[...Array(4)].map((_, i) => (
        <div key={i} className={`w-4 h-4 rounded-full border-2 transition-all duration-200 ${
          pin.length > i
            ? hasError ? 'bg-red-500 border-red-500' : 'bg-indigo-500 border-indigo-500 scale-110'
            : hasError ? 'border-red-400 animate-pulse' : 'border-slate-600'
        }`} />
      ))}
    </div>
  );

  const NumPad = ({ onKey, onBack }) => (
    <div className="grid grid-cols-3 gap-4 max-w-[220px] mx-auto">
      {[1,2,3,4,5,6,7,8,9].map(n => (
        <button key={n} type="button" onClick={() => onKey(String(n))}
          className="h-12 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white font-bold text-lg transition-colors">
          {n}
        </button>
      ))}
      <button type="button" onClick={resetPin}
        className="h-12 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-500 font-bold text-xs uppercase tracking-tighter transition-colors">
        Reset
      </button>
      <button type="button" onClick={() => onKey('0')}
        className="h-12 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white font-bold text-lg transition-colors">
        0
      </button>
      <button type="button" onClick={onBack}
        className="h-12 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-400 transition-colors flex items-center justify-center">
        <Delete className="w-5 h-5" />
      </button>
    </div>
  );

  /* ── WELCOME ── */
  if (step === -1) {
    return (
      <div className="fixed inset-0 bg-slate-950 flex flex-col items-center justify-center p-8 font-sans">
        <div className="absolute inset-0 opacity-10 pointer-events-none overflow-hidden">
          <div className="absolute -top-20 -left-20 w-80 h-80 bg-indigo-500 rounded-full blur-[120px]" />
          <div className="absolute bottom-40 right-10 w-60 h-60 bg-purple-500 rounded-full blur-[100px]" />
        </div>
        <div className="z-10 text-center max-w-md">
          <BatposWordmark size="xl" variant="stacked" className="mb-10 justify-center" />
          <p className="text-slate-400 text-base mb-2">Your all-in-one offline point-of-sale system.</p>
          <p className="text-slate-500 text-sm mb-10">Works for any business — retail, restaurant, pharmacy, salon, and more.</p>
          <button onClick={() => setStep(0)}
            className="px-10 py-4 bg-indigo-600 hover:bg-indigo-500 text-white rounded-2xl font-bold text-base flex items-center gap-3 mx-auto transition-all shadow-lg shadow-indigo-600/30">
            Get Started <ChevronRight className="w-5 h-5" />
          </button>
        </div>
      </div>
    );
  }

  /* ── WIZARD SHELL ── */
  return (
    <div className="fixed inset-0 bg-slate-950 flex flex-col font-sans overflow-hidden">
      <div className="absolute inset-0 opacity-5 pointer-events-none overflow-hidden">
        <div className="absolute -top-20 -left-20 w-80 h-80 bg-indigo-500 rounded-full blur-[120px]" />
      </div>

      {/* Progress bar */}
      <div className="relative z-10 px-8 pt-8 pb-0">
        <div className="flex items-center gap-2 max-w-2xl mx-auto">
          {STEPS.map((s, i) => (
            <React.Fragment key={i}>
              <div className="flex flex-col items-center gap-1 min-w-0">
                <div className={`w-9 h-9 rounded-xl flex items-center justify-center border transition-all ${
                  i < step  ? 'bg-indigo-600 border-indigo-600 text-white' :
                  i === step ? 'bg-indigo-600/20 border-indigo-500 text-indigo-400' :
                               'bg-slate-800 border-slate-700 text-slate-600'
                }`}>
                  {i < step ? <Check className="w-4 h-4" /> : <s.icon className="w-4 h-4" />}
                </div>
                <span className={`text-[9px] font-bold uppercase tracking-widest ${i === step ? 'text-indigo-400' : 'text-slate-600'}`}>
                  {s.label}
                </span>
              </div>
              {i < STEPS.length - 1 && (
                <div className={`flex-1 h-px mb-5 transition-all ${i < step ? 'bg-indigo-600' : 'bg-slate-800'}`} />
              )}
            </React.Fragment>
          ))}
        </div>
      </div>

      {/* Step content */}
      <div className="relative z-10 flex-1 flex items-center justify-center p-8 overflow-y-auto">
        <div className="w-full max-w-2xl">

          {/* Step 0 — Business Type */}
          {step === 0 && (
            <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-300 pt-4">
              <div>
                <h2 className="text-2xl font-bold text-white mb-1">What type of business are you?</h2>
                <p className="text-slate-400 text-sm">BATPOS will adapt to your business — categories, terminology, and features.</p>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-3 gap-3 max-h-96 overflow-y-auto pr-2">
                {BUSINESS_TYPES.map(bt => (
                  <button key={bt.id} type="button" onClick={() => selectBusiness(bt)}
                    className={`flex flex-col items-start gap-2 p-4 rounded-2xl border text-left transition-all ${
                      businessType?.id === bt.id
                        ? 'bg-indigo-600/20 border-indigo-500 shadow-lg shadow-indigo-500/10'
                        : 'bg-slate-800/50 border-slate-700 hover:border-slate-600 hover:bg-slate-800'
                    }`}>
                    <span className="text-2xl">{bt.emoji}</span>
                    <div>
                      <p className={`text-sm font-bold ${businessType?.id === bt.id ? 'text-indigo-300' : 'text-slate-200'}`}>{bt.label}</p>
                      <p className="text-[10px] text-slate-500 mt-0.5">{bt.desc}</p>
                    </div>
                    {businessType?.id === bt.id && (
                      <div className="ml-auto mt-1">
                        <Check className="w-4 h-4 text-indigo-400" />
                      </div>
                    )}
                  </button>
                ))}
              </div>

              {/* Credit toggle */}
              <div className="bg-slate-800/60 border border-slate-700 rounded-2xl p-5">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-bold text-white">Allow Credit Sales (Khata / Udhaar)</p>
                    <p className="text-xs text-slate-500 mt-0.5">Customers can purchase on credit and pay later. You can change this anytime.</p>
                  </div>
                  <button type="button" onClick={() => setAllowCredit(v => !v)}
                    className={`ml-4 flex items-center gap-2 px-4 py-2 rounded-xl font-bold text-xs border transition-all ${
                      allowCredit
                        ? 'bg-emerald-500 border-emerald-600 text-white'
                        : 'bg-slate-700 border-slate-600 text-slate-400'
                    }`}>
                    {allowCredit ? <ToggleRight className="w-5 h-5" /> : <ToggleLeft className="w-5 h-5" />}
                    {allowCredit ? 'Enabled' : 'Disabled'}
                  </button>
                </div>
              </div>

              {/* Partial payments toggle */}
              <div className="bg-slate-800/60 border border-slate-700 rounded-2xl p-5">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-bold text-white">Allow Partial Payments</p>
                    <p className="text-xs text-slate-500 mt-0.5">Customers can pay part of the bill now and the rest later. Works for any business type. You can change this anytime in Settings.</p>
                  </div>
                  <button type="button" onClick={() => setAllowPartialPayments(v => !v)}
                    className={`ml-4 flex items-center gap-2 px-4 py-2 rounded-xl font-bold text-xs border transition-all ${
                      allowPartialPayments
                        ? 'bg-emerald-500 border-emerald-600 text-white'
                        : 'bg-slate-700 border-slate-600 text-slate-400'
                    }`}>
                    {allowPartialPayments ? <ToggleRight className="w-5 h-5" /> : <ToggleLeft className="w-5 h-5" />}
                    {allowPartialPayments ? 'Enabled' : 'Disabled'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Step 1 — Store Info */}
          {step === 1 && (
            <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-300">
              <div>
                <h2 className="text-2xl font-bold text-white mb-1">Store Information</h2>
                <p className="text-slate-400 text-sm">This appears on receipts and reports.</p>
              </div>
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5">Store Name *</label>
                  <input type="text" value={storeName} onChange={e => setStoreName(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && document.getElementById('wz-address')?.focus()}
                    placeholder="e.g. BAT Clothing" className={inp} autoFocus />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5">Address</label>
                  <input id="wz-address" type="text" value={address} onChange={e => setAddress(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && document.getElementById('wz-phone')?.focus()}
                    placeholder="Shop #5, Main Bazaar, Lahore" className={inp} />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5">Phone</label>
                    <input id="wz-phone" type="text" value={phone} onChange={e => setPhone(e.target.value)}
                      placeholder="0300-0000000" className={inp} />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5">Province</label>
                    <select value={province} onChange={e => setProvince(e.target.value)} className={inp}>
                      <option>Punjab</option><option>Sindh</option><option>KPK</option>
                      <option>Balochistan</option><option>ICT</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5">NTN (Optional)</label>
                    <input type="text" value={ntn} onChange={e => setNtn(e.target.value)}
                      placeholder="National Tax Number" className={inp} />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5">STRN (Optional)</label>
                    <input type="text" value={strn} onChange={e => setStrn(e.target.value)}
                      placeholder="Sales Tax Registration Number" className={inp} />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5">Receipt Footer Message</label>
                  <input type="text" value={receiptFooter} onChange={e => setReceiptFooter(e.target.value)}
                    placeholder="e.g. Thank you for your business!" className={inp} />
                  <p className="text-xs text-slate-500 mt-1">This message will appear at the bottom of all receipts.</p>
                </div>
              </div>
            </div>
          )}

          {/* Step 2 — Admin Account */}
          {step === 2 && (
            <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-300">
              <div>
                <h2 className="text-2xl font-bold text-white mb-1">Admin Account</h2>
                <p className="text-slate-400 text-sm">This will be the primary admin login for BATPOS.</p>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5">Your Name *</label>
                <input type="text" value={adminName} onChange={e => setAdminName(e.target.value)}
                  placeholder="e.g. Talha" className={inp} autoFocus />
              </div>
              <div className="bg-slate-900 border border-slate-700 rounded-2xl p-6">
                <div className="mb-2 flex items-center gap-2 justify-center">
                  <div className={`text-xs font-bold uppercase tracking-widest ${pinStage === 'enter' ? 'text-indigo-400' : 'text-slate-600'}`}>Step 1: Enter</div>
                  <div className="w-2 h-2 bg-slate-700 rounded-full" />
                  <div className={`text-xs font-bold uppercase tracking-widest ${pinStage === 'confirm' ? 'text-indigo-400' : 'text-slate-600'}`}>Step 2: Confirm</div>
                </div>
                <p className="text-xs font-bold text-slate-500 uppercase tracking-widest text-center mb-4">
                  {pinStage === 'enter'
                    ? (adminPin.length < 4 ? 'Enter 4-Digit PIN' : 'PIN entered — now confirm it')
                    : (confirmPin.length < 4 ? 'Re-enter PIN to Confirm' : pinError ? 'PINs do not match!' : 'PIN confirmed!')}
                </p>
                <PinDots pin={currentPin} hasError={pinError} />
                {adminPin.length === 4 && confirmPin.length === 4 && !pinError && (
                  <div className="flex items-center justify-center gap-2 text-emerald-400 text-sm font-bold mb-4">
                    <Check className="w-4 h-4" /> PIN set successfully
                  </div>
                )}
                <NumPad onKey={handlePinKey} onBack={handlePinBackspace} />
                {pinError && confirmPin.length > 0 && (
                  <div className="mt-4 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2 text-center text-xs text-red-400 font-bold">
                    PINs do not match. Re-entering both PINs.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Step 3 — Categories */}
          {step === 3 && (
            <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-300">
              <div>
                <h2 className="text-2xl font-bold text-white mb-1">Product Categories</h2>
                <p className="text-slate-400 text-sm">We pre-selected categories for your business type. Toggle or add more.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {(businessType?.categories || []).map(cat => (
                  <button key={cat} type="button" onClick={() => toggleCat(cat)}
                    className={`px-3 py-1.5 rounded-xl text-sm font-bold border transition-all ${
                      selected.has(cat)
                        ? 'bg-indigo-600/20 border-indigo-500 text-indigo-300'
                        : 'bg-slate-800 border-slate-700 text-slate-500 hover:border-slate-600'
                    }`}>
                    {selected.has(cat) && <span className="mr-1 text-indigo-400">✓</span>}{cat}
                  </button>
                ))}
                {extraCats.map(cat => (
                  <div key={cat} className="flex items-center gap-1 px-3 py-1.5 rounded-xl text-sm font-bold bg-purple-600/20 border border-purple-500 text-purple-300">
                    <span className="mr-0.5">✓</span>{cat}
                    <button type="button" onClick={() => removeExtra(cat)} className="ml-1 text-purple-400 hover:text-red-400">
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
              <div className="flex gap-2">
                <input type="text" value={customCat} onChange={e => setCustomCat(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && addCustomCat()}
                  placeholder="Add custom category..." className={inp + ' flex-1'} />
                <button type="button" onClick={addCustomCat}
                  className="px-4 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl font-bold transition-all">
                  <Plus className="w-5 h-5" />
                </button>
              </div>
              <p className="text-xs text-slate-600">{selected.size} categor{selected.size === 1 ? 'y' : 'ies'} selected</p>
            </div>
          )}

          {/* Step 4 — Tax Rates */}
          {step === 4 && (
            <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-300">
              <div>
                <h2 className="text-2xl font-bold text-white mb-1">Tax Rates</h2>
                <p className="text-slate-400 text-sm">Set the GST/tax rates applied to sales by payment method.</p>
              </div>
              <div className="space-y-4">
                {/* Cash tax - custom input only */}
                <div className="bg-slate-800/60 border border-slate-700 rounded-2xl p-5">
                  <label className="block text-xs font-bold text-slate-400 mb-3 uppercase tracking-widest">Cash Sales Tax (%)</label>
                  <p className="text-xs text-slate-500 mb-3">Applied when customer pays in cash</p>
                  <input
                    type="number"
                    value={cashTax}
                    onChange={(e) => setCashTax(Math.max(0, Math.min(30, parseInt(e.target.value) || 0)))}
                    min="0"
                    max="30"
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-slate-200 text-center font-bold text-lg focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                  />
                </div>

                {/* Card tax - custom input only */}
                <div className="bg-slate-800/60 border border-slate-700 rounded-2xl p-5">
                  <label className="block text-xs font-bold text-slate-400 mb-3 uppercase tracking-widest">Card Sales Tax (%)</label>
                  <p className="text-xs text-slate-500 mb-3">Applied when customer pays by card</p>
                  <input
                    type="number"
                    value={cardTax}
                    onChange={(e) => setCardTax(Math.max(0, Math.min(30, parseInt(e.target.value) || 0)))}
                    min="0"
                    max="30"
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg py-2 px-3 text-slate-200 text-center font-bold text-lg focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                  />
                </div>

                <div className="bg-slate-900/60 border border-slate-700/50 rounded-xl p-4 text-xs text-slate-500 leading-relaxed">
                  <strong>Pakistan Standard:</strong> GST-registered businesses typically use 16% for cash and 5% for card. You can customize these rates now and change them anytime in Settings.
                </div>
              </div>
            </div>
          )}

          {/* Step 5 — License Key (REQUIRED) */}
          {step === 5 && (
            <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-300">
              <div>
                <h2 className="text-2xl font-bold text-white mb-2">License Key (Required)</h2>
                <p className="text-slate-400 text-sm">Enter your BATPOS license key to activate your system. This is required to use BATPOS.</p>
              </div>

              <div className="space-y-4">
                <div className="bg-red-500/10 border border-red-500/30 rounded-2xl p-5">
                  <div className="flex items-start gap-3">
                    <AlertTriangle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-bold text-red-300 mb-1">License Key Required</p>
                      <p className="text-xs text-red-200 leading-relaxed">
                        Your system will not work without a valid BATPOS license key. This enables cloud backup, data protection, and all features. Contact support at <span className="font-mono font-bold">+92 3218459116</span> to purchase or activate your license.
                      </p>
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-400 mb-3 uppercase tracking-widest">License Key</label>
                  <input
                    type="text"
                    value={licenseKey}
                    onChange={(e) => {
                      setLicenseKey(e.target.value.toUpperCase());
                      setLicenseError('');
                    }}
                    placeholder="XXXX-XXXX-XXXX-XXXX"
                    autoFocus
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl py-3 px-4 text-slate-200 text-center font-mono text-sm uppercase focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 mb-4"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      if (!licenseKey.trim()) {
                        setLicenseError('License key is required. Contact +92 3218459116 to get your key.');
                        return;
                      }
                      setValidatingLicense(true);
                      setLicenseError('');
                      try {
                        const result = await window.api.cloudActivateLicense(licenseKey.trim());
                        setValidatingLicense(false);
                        if (result?.active) {
                          setLicenseError('');
                          setLicenseValidated(true);
                          // License validated. Main process has it in memory for Settings to read via IPC.
                        } else {
                          setLicenseValidated(false);
                          setLicenseError(result?.message || 'Invalid license key. Please check and try again. Contact +92 3218459116 for support.');
                        }
                      } catch (err) {
                        setValidatingLicense(false);
                        setLicenseValidated(false);
                        setLicenseError('Error validating license. Please try again.');
                        console.error('License validation error:', err);
                      }
                    }}
                    disabled={validatingLicense || !licenseKey.trim() || licenseValidated}
                    className="w-full py-3 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold rounded-lg uppercase tracking-widest text-xs transition-all flex items-center justify-center gap-2"
                  >
                    {validatingLicense ? (
                      <>
                        <Loader className="w-4 h-4 animate-spin" />
                        Validating...
                      </>
                    ) : licenseValidated ? (
                      <>
                        <Check className="w-4 h-4" />
                        License Validated ✓
                      </>
                    ) : (
                      'Validate License Key'
                    )}
                  </button>
                </div>

                {licenseError && (
                  <div className="bg-red-500/10 border border-red-500/30 rounded-xl p-4 flex items-start gap-3">
                    <AlertTriangle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
                    <p className="text-xs text-red-300">{licenseError}</p>
                  </div>
                )}

                <div className="bg-slate-900/60 border border-slate-700/50 rounded-xl p-4">
                  <p className="text-xs text-slate-400 leading-relaxed">
                    <strong>Getting your license key:</strong> Contact BATPOS support at <span className="font-mono font-bold">+92 3218459116</span> to purchase or activate your license. They will provide your key within minutes.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Error */}
          {error && (
            <div className="mt-4 bg-red-500/10 border border-red-500/30 rounded-xl px-4 py-3 text-sm text-red-400 font-medium">
              {error}
            </div>
          )}

          {/* Navigation */}
          <div className="flex items-center gap-4 mt-8">
            {step > 0 && (
              <button type="button" onClick={back} disabled={saving}
                className="flex items-center gap-2 px-5 py-3 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl font-bold text-sm transition-all disabled:opacity-50">
                <ChevronLeft className="w-4 h-4" /> Back
              </button>
            )}
            <button type="button" onClick={next} disabled={saving}
              className="flex-1 flex items-center justify-center gap-2 px-6 py-3 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl font-bold text-sm transition-all disabled:opacity-50 shadow-lg shadow-indigo-600/20">
              {saving ? (
                <><div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" /> Setting up...</>
              ) : step === STEPS.length - 1 ? (
                <><Check className="w-4 h-4" /> Finish Setup</>
              ) : (
                <>Continue <ChevronRight className="w-4 h-4" /></>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
