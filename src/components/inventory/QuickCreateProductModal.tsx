'use client';

import React, { useState, useEffect } from 'react';
import {
  X,
  Package,
  Wrench,
  CheckCircle2,
  AlertTriangle,
  Cpu,
  Hash,
} from 'lucide-react';
import { isComputerSystemCategory } from '@/lib/product-validation';
import HsnSearchInput from '@/components/common/HsnSearchInput';
import {
  HsnMappingEntry,
  PRODUCT_PHYSICAL_CATEGORIES,
  parseHsnMappings,
  findHsnMappingForCategory,
  isGenericOrKnownHsn,
} from '@/lib/hsn';

interface QuickCreateProductModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialName?: string;
  onSuccess: (product: any) => void;
}

export default function QuickCreateProductModal({
  isOpen,
  onClose,
  initialName = '',
  onSuccess,
}: QuickCreateProductModalProps) {
  const [productType, setProductType] = useState<'PHYSICAL' | 'SERVICE'>('PHYSICAL');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Laptop');
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [condition, setCondition] = useState('Refurbished Grade A');
  const [cpu, setCpu] = useState('');
  const [generation, setGeneration] = useState('');
  const [ram, setRam] = useState('');
  const [storage, setStorage] = useState('');
  const [hsn, setHsn] = useState('84713010');
  const [hsnManuallyEdited, setHsnManuallyEdited] = useState(false);
  const [hsnMappings, setHsnMappings] = useState<HsnMappingEntry[]>(() => parseHsnMappings(null));
  const [gstPercent, setGstPercent] = useState('18');
  const [purchasePrice, setPurchasePrice] = useState('');
  const [sellingPrice, setSellingPrice] = useState('');
  const [initialStock, setInitialStock] = useState('1');
  const [warranty, setWarranty] = useState('6 Months');
  const [serialInput, setSerialInput] = useState('');
  const [serialList, setSerialList] = useState<string[]>([]);
  const [notes, setNotes] = useState('');

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [duplicateProduct, setDuplicateProduct] = useState<any | null>(null);

  useEffect(() => {
    if (isOpen) {
      fetch('/api/settings/hsn')
        .then((r) => r.json())
        .then((res) => {
          if (res.success && res.data?.mappings) {
            setHsnMappings(parseHsnMappings(res.data.mappings));
          }
        })
        .catch(() => {});

      setName(initialName || '');
      const lower = (initialName || '').toLowerCase();
      if (lower.includes('dell')) setBrand('Dell');
      else if (lower.includes('hp')) setBrand('HP');
      else if (lower.includes('lenovo')) setBrand('Lenovo');
      else if (lower.includes('apple') || lower.includes('macbook')) setBrand('Apple');
      else if (lower.includes('asus')) setBrand('Asus');
      else if (lower.includes('acer')) setBrand('Acer');
      else setBrand('');

      setHsnManuallyEdited(false);

      if (lower.includes('service') || lower.includes('repair') || lower.includes('cleaning')) {
        setProductType('SERVICE');
        setCategory('Repair Service');
        setHsn('9987');
        setInitialStock('0');
      } else {
        setProductType('PHYSICAL');
        setCategory('Laptop');
        const suggested = findHsnMappingForCategory('Laptop', hsnMappings);
        setHsn(suggested?.codes[0] || '84713010');
        setInitialStock('1');
      }

      setErrorMsg(null);
      setDuplicateProduct(null);
      setSerialList([]);
      setSerialInput('');
    }
  }, [isOpen, initialName]);

  if (!isOpen) return null;

  const isComputer =
    isComputerSystemCategory(category) ||
    category === 'Laptop' ||
    category === 'Desktop' ||
    category === 'Desktop / PC' ||
    category === 'Custom PC';

  const handleCategoryChange = (newCategory: string) => {
    setCategory(newCategory);
    if (!hsnManuallyEdited || isGenericOrKnownHsn(hsn, hsnMappings)) {
      const match = findHsnMappingForCategory(newCategory, hsnMappings);
      if (match?.codes[0]) {
        setHsn(match.codes[0]);
        setHsnManuallyEdited(false);
      }
    }
  };

  const handleAddSerial = () => {
    const trimmed = serialInput.trim();
    if (trimmed && !serialList.includes(trimmed)) {
      setSerialList([...serialList, trimmed]);
      setSerialInput('');
    }
  };

  const handleRemoveSerial = (index: number) => {
    setSerialList(serialList.filter((_, i) => i !== index));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setErrorMsg('Product name is required.');
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    setDuplicateProduct(null);

    try {
      const payload: any = {
        name: name.trim(),
        productType,
        category,
        brand: brand.trim() || null,
        model: model.trim() || null,
        hsn: hsn.trim() || (productType === 'SERVICE' ? '9987' : '8471'),
        gstPercent: parseFloat(gstPercent) || 0,
        purchasePrice: parseFloat(purchasePrice) || 0,
        sellingPrice: parseFloat(sellingPrice) || 0,
        notes: notes.trim() || null,
      };

      if (productType === 'PHYSICAL') {
        payload.condition = condition;
        payload.initialStock = parseInt(initialStock) || 1;
        payload.minStock = 1;
        payload.warranty = warranty.trim() || '6 Months';
        if (isComputer) {
          payload.cpu = cpu.trim() || null;
          payload.generation = generation.trim() || null;
          payload.ram = ram.trim() || null;
          payload.storage = storage.trim() || null;
        }
        if (serialList.length > 0) {
          payload.serialNumbers = serialList;
        }
      } else {
        payload.initialStock = 0;
        payload.minStock = 0;
        payload.warranty = warranty.trim() || '30 Days Service Warranty';
      }

      const res = await fetch('/api/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const json = await res.json();

      if (res.status === 409 && json.existingProduct) {
        setDuplicateProduct(json.existingProduct);
        setErrorMsg(json.error || 'A product with this name already exists in inventory.');
        return;
      }

      if (json.success && json.data) {
        onSuccess(json.data);
        onClose();
      } else {
        setErrorMsg(json.error || 'Failed to create product.');
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Error occurred while saving product.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="w-full max-w-2xl bg-white rounded-2xl shadow-xl p-6 border border-slate-200 my-8">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-slate-900 flex items-center justify-center text-white">
              <Package className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">Add Item to Inventory</h3>
              <p className="text-xs text-slate-500">
                Register product details and append to active invoice
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 p-1.5 rounded-lg hover:bg-slate-100 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {errorMsg && (
          <div className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="font-semibold">{errorMsg}</p>
              {duplicateProduct && (
                <div className="mt-2 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onSuccess(duplicateProduct);
                      onClose();
                    }}
                    className="px-3 py-1 bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-semibold text-xs transition"
                  >
                    Select Existing ({duplicateProduct.name})
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          {/* Product Type Tabs */}
          <div>
            <label className="block text-slate-700 font-semibold mb-1">Item Nature</label>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => {
                  setProductType('PHYSICAL');
                  const nextCat = category === 'Repair Service' ? 'Laptop' : category;
                  if (category === 'Repair Service') setCategory(nextCat);
                  if (!hsnManuallyEdited) {
                    const match = findHsnMappingForCategory(nextCat, hsnMappings);
                    setHsn(match?.codes[0] || '84713010');
                  }
                  setInitialStock('1');
                }}
                className={`py-2 px-3 rounded-xl border text-left font-semibold transition flex items-center justify-between ${productType === 'PHYSICAL'
                  ? 'border-slate-900 bg-slate-900 text-white shadow-xs'
                  : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
              >
                <div className="flex items-center gap-2">
                  <Package className="w-4 h-4" />
                  <span>Physical Product</span>
                </div>
                <span className={`text-[10px] font-medium ${productType === 'PHYSICAL' ? 'text-slate-300' : 'text-slate-500'}`}>
                  Tracked Stock
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setProductType('SERVICE');
                  setCategory('Repair Service');
                  if (!hsnManuallyEdited) {
                    setHsn('9987');
                  }
                  setInitialStock('0');
                }}
                className={`py-2 px-3 rounded-xl border text-left font-semibold transition flex items-center justify-between ${productType === 'SERVICE'
                  ? 'border-slate-900 bg-slate-900 text-white shadow-xs'
                  : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
              >
                <div className="flex items-center gap-2">
                  <Wrench className="w-4 h-4" />
                  <span>Service / Labor</span>
                </div>
                <span className={`text-[10px] font-medium ${productType === 'SERVICE' ? 'text-slate-300' : 'text-slate-500'}`}>
                  Non-Stock
                </span>
              </button>
            </div>
          </div>

          {/* Item Name */}
          <div>
            <label className="block text-slate-700 font-semibold mb-1">
              Item Name <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Dell Latitude 5410, HP EliteBook 840 G5"
              className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:border-slate-900"
            />
          </div>

          {/* Category, Brand, Model */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-slate-600 font-medium mb-1">Category</label>
              <select
                value={category}
                onChange={(e) => handleCategoryChange(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:border-slate-900"
              >
                {productType === 'SERVICE' ? (
                  <>
                    <option value="Repair Service">Repair Service</option>
                    <option value="Installation">Installation & Setup</option>
                    <option value="Maintenance">Cleaning & Maintenance</option>
                    <option value="Data Recovery">Data Recovery</option>
                    <option value="Other Service">Other Service</option>
                  </>
                ) : (
                  PRODUCT_PHYSICAL_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label className="block text-slate-600 font-medium mb-1">Brand</label>
              <input
                type="text"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                placeholder="e.g. Dell, HP, Lenovo"
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:border-slate-900"
              />
            </div>

            <div>
              <label className="block text-slate-600 font-medium mb-1">Model / Sub-series</label>
              <input
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="e.g. 5490, T480, G3"
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:border-slate-900"
              />
            </div>
          </div>

          {/* Computer Specifications */}
          {productType === 'PHYSICAL' && isComputer && (
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <Cpu className="w-3.5 h-3.5 text-slate-600" />
                <span>Hardware Specifications</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-0.5">Processor</label>
                  <input
                    type="text"
                    value={cpu}
                    onChange={(e) => setCpu(e.target.value)}
                    placeholder="e.g. Core i5"
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-0.5">Generation</label>
                  <input
                    type="text"
                    value={generation}
                    onChange={(e) => setGeneration(e.target.value)}
                    placeholder="e.g. 8th Gen"
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-0.5">RAM</label>
                  <input
                    type="text"
                    value={ram}
                    onChange={(e) => setRam(e.target.value)}
                    placeholder="e.g. 16GB"
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-0.5">Storage</label>
                  <input
                    type="text"
                    value={storage}
                    onChange={(e) => setStorage(e.target.value)}
                    placeholder="e.g. 512GB SSD"
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Pricing, Tax & Stock */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-slate-600 font-medium mb-1">
                Selling Rate (₹) <span className="text-rose-500">*</span>
              </label>
              <input
                type="number"
                step="any"
                required
                value={sellingPrice}
                onChange={(e) => setSellingPrice(e.target.value)}
                placeholder="0.00"
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg font-mono tabular-nums font-semibold text-slate-900 focus:outline-none focus:border-slate-900"
              />
            </div>

            <div>
              <label className="block text-slate-600 font-medium mb-1">Purchase Cost (₹)</label>
              <input
                type="number"
                step="any"
                value={purchasePrice}
                onChange={(e) => setPurchasePrice(e.target.value)}
                placeholder="0.00"
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg font-mono tabular-nums text-slate-800 focus:outline-none focus:border-slate-900"
              />
            </div>

            <div>
              <label className="block text-slate-600 font-medium mb-1">GST Rate (%)</label>
              <select
                value={gstPercent}
                onChange={(e) => setGstPercent(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg font-mono tabular-nums text-slate-800 focus:outline-none focus:border-slate-900"
              >
                <option value="0">0%</option>
                <option value="5">5%</option>
                <option value="12">12%</option>
                <option value="18">18%</option>
                <option value="28">28%</option>
              </select>
            </div>

            <div>
              <label className="block text-slate-600 font-medium mb-1">HSN Code</label>
              <HsnSearchInput
                value={hsn}
                category={category}
                mappings={hsnMappings}
                onChange={(code, isManual) => {
                  setHsn(code);
                  if (isManual) setHsnManuallyEdited(true);
                }}
              />
            </div>
          </div>

          {/* Stock, Condition, Warranty */}
          {productType === 'PHYSICAL' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-slate-600 font-medium mb-1">
                  Initial Units <span className="text-rose-500">*</span>
                </label>
                <input
                  type="number"
                  min="1"
                  required
                  value={initialStock}
                  onChange={(e) => setInitialStock(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg font-mono tabular-nums font-semibold text-slate-900 focus:outline-none focus:border-slate-900"
                />
              </div>

              <div>
                <label className="block text-slate-600 font-medium mb-1">Condition</label>
                <select
                  value={condition}
                  onChange={(e) => setCondition(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:border-slate-900"
                >
                  <option value="Brand New">Brand New</option>
                  <option value="Refurbished Grade A">Refurbished Grade A</option>
                  <option value="Used / Second Hand">Used / Second Hand</option>
                  <option value="Open Box">Open Box</option>
                </select>
              </div>

              <div>
                <label className="block text-slate-600 font-medium mb-1">Warranty</label>
                <input
                  type="text"
                  value={warranty}
                  onChange={(e) => setWarranty(e.target.value)}
                  placeholder="e.g. 6 Months"
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:border-slate-900"
                />
              </div>
            </div>
          )}

          {/* Serial Number entry */}
          {productType === 'PHYSICAL' && (
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
              <label className="block text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                <Hash className="w-3.5 h-3.5 text-slate-500" />
                <span>Serial Numbers (Optional)</span>
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={serialInput}
                  onChange={(e) => setSerialInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddSerial();
                    }
                  }}
                  placeholder="Enter serial number and press Add"
                  className="flex-1 px-3 py-1.5 bg-white border border-slate-300 rounded-lg font-mono text-xs focus:outline-none focus:border-slate-900"
                />
                <button
                  type="button"
                  onClick={handleAddSerial}
                  className="px-3 py-1.5 bg-slate-900 text-white rounded-lg font-semibold text-xs hover:bg-slate-800 transition"
                >
                  Add
                </button>
              </div>

              {serialList.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {serialList.map((sn, idx) => (
                    <span
                      key={idx}
                      className="inline-flex items-center gap-1 px-2 py-0.5 bg-slate-200 text-slate-800 rounded font-mono text-[11px] font-medium"
                    >
                      {sn}
                      <button
                        type="button"
                        onClick={() => handleRemoveSerial(idx)}
                        className="text-slate-400 hover:text-rose-600"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Action Buttons */}
          <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-lg font-semibold transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-lg transition flex items-center gap-2 disabled:opacity-50"
            >
              {loading ? (
                <>
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  <span>Saving...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Save & Insert Item</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}