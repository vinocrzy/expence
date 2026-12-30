'use client';

import { useState, useEffect, useMemo } from 'react';
import { X, PackagePlus, Save, Sparkles } from 'lucide-react';
import {
  PANTRY_CATEGORIES,
  PANTRY_CATEGORY_META,
  findCatalogMatch,
} from '@/lib/pantry-parser';
import {
  fuzzyMatchCatalogWasm,
  loadPantryWasm,
  parseQtyUnitWasm,
  type PantryWasmExports,
} from '@/lib/wasm/pantry-wasm';
import type {
  PantryBaseUnit,
  PantryCategory,
  PantryItem,
  PantryStatus,
} from '@/lib/db-types';

interface AddPantryItemModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialItem?: PantryItem;
  defaultCategory?: PantryCategory;
  onSave: (payload: {
    id?: string;
    canonicalName: string;
    pantryCategory: PantryCategory;
    quantity?: number;
    baseUnit?: PantryBaseUnit;
    status: PantryStatus;
    isStaple: boolean;
    notes?: string;
    lastTotalPrice?: number;
  }) => Promise<void>;
}

const UNITS: { value: PantryBaseUnit; label: string }[] = [
  { value: 'g', label: 'Grams (g)' },
  { value: 'ml', label: 'Millilitres (ml)' },
  { value: 'pcs', label: 'Pieces (pcs)' },
  { value: 'pack', label: 'Packs' },
];

const STATUS_OPTIONS: { value: PantryStatus; label: string; activeClass: string }[] = [
  {
    value: 'IN_STOCK',
    label: 'In Stock',
    activeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
  },
  {
    value: 'LOW',
    label: 'Running Low',
    activeClass: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
  },
  {
    value: 'OUT',
    label: 'Out of Stock',
    activeClass: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
  },
];

export default function AddPantryItemModal({
  isOpen,
  onClose,
  initialItem,
  defaultCategory = 'GROCERIES',
  onSave,
}: AddPantryItemModalProps) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState<PantryCategory>(defaultCategory);
  const [quantity, setQuantity] = useState('');
  const [unit, setUnit] = useState<PantryBaseUnit>('g');
  const [status, setStatus] = useState<PantryStatus>('IN_STOCK');
  const [isStaple, setIsStaple] = useState(false);
  const [price, setPrice] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [pantryWasm, setPantryWasm] = useState<PantryWasmExports | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    loadPantryWasm().then((mod) => {
      if (active && mod) setPantryWasm(mod);
    });
    return () => {
      active = false;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    if (initialItem) {
      setName(initialItem.canonicalName);
      setCategory(initialItem.pantryCategory);
      setQuantity(initialItem.quantity !== undefined ? String(initialItem.quantity) : '');
      setUnit(initialItem.baseUnit ?? 'g');
      setStatus(initialItem.status);
      setIsStaple(initialItem.isStaple);
      setPrice(initialItem.lastTotalPrice !== undefined ? String(initialItem.lastTotalPrice) : '');
      setNotes(initialItem.notes ?? '');
    } else {
      setName('');
      setCategory(defaultCategory);
      setQuantity('');
      setUnit(defaultCategory === 'DAIRY' ? 'ml' : 'g');
      setStatus('IN_STOCK');
      setIsStaple(false);
      setPrice('');
      setNotes('');
    }
  }, [isOpen, initialItem, defaultCategory]);

  // Auto-suggest category & unit when typing a new known item
  const handleNameChange = (val: string) => {
    setName(val);
    if (!initialItem && val.trim().length >= 3) {
      const match = findCatalogMatch(val);
      if (match) {
        setCategory(match.pantryCategory);
        setUnit(match.defaultUnit);
        setIsStaple(Boolean(match.isStaple));
      }
    }
  };

  // Blood Wasm offline fuzzy typo suggestion (e.g. "tamator" -> Tomato, "2kg chiken" -> Chicken + 2000g)
  const fuzzySuggestion = useMemo(() => {
    if (initialItem || !pantryWasm) return null;
    const raw = name.trim();
    if (raw.length < 3) return null;
    if (findCatalogMatch(raw)) return null;

    const parsedQty = parseQtyUnitWasm(raw, pantryWasm);
    const cleanedWord = parsedQty
      ? raw.replace(/^(?:half|quarter|\d+(?:\.\d+)?)\s*(?:kgs?|kilo|gms?|grams?|g|ltr|litres?|liters?|l|ml|doz(?:en)?|packs?|pkt|packets?|pcs?|pieces?)?\s+/i, '').trim()
      : raw;

    if (cleanedWord.length < 3) return null;
    const fuzzy = fuzzyMatchCatalogWasm(cleanedWord, 2, pantryWasm);
    if (!fuzzy) return null;
    if (fuzzy.distance === 0 && !parsedQty) return null;
    return { ...fuzzy, parsedQty };
  }, [initialItem, name, pantryWasm]);

  const applyFuzzySuggestion = () => {
    if (!fuzzySuggestion) return;
    setName(fuzzySuggestion.item.canonicalName);
    setCategory(fuzzySuggestion.item.pantryCategory);
    setIsStaple(Boolean(fuzzySuggestion.item.isStaple));
    if (fuzzySuggestion.parsedQty) {
      setQuantity(String(fuzzySuggestion.parsedQty.quantity));
      setUnit(fuzzySuggestion.parsedQty.baseUnit);
    } else {
      setUnit(fuzzySuggestion.item.defaultUnit);
    }
  };

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Please enter an item name.');
      return;
    }

    const parsedQty = quantity.trim() === '' ? undefined : Number(quantity);
    if (parsedQty !== undefined && (!Number.isFinite(parsedQty) || parsedQty < 0)) {
      setError('Quantity must be a valid non-negative number.');
      return;
    }

    const parsedPrice = price.trim() === '' ? undefined : Number(price);
    if (parsedPrice !== undefined && (!Number.isFinite(parsedPrice) || parsedPrice < 0)) {
      setError('Price must be a valid non-negative number.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      await onSave({
        id: initialItem?.id,
        canonicalName: name.trim(),
        pantryCategory: category,
        quantity: parsedQty,
        baseUnit: parsedQty !== undefined ? unit : undefined,
        status,
        isStaple,
        notes: notes.trim() || undefined,
        lastTotalPrice: parsedPrice,
      });
      onClose();
    } catch (err) {
      console.error(err);
      setError('Failed to save item. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <div className="w-full max-w-md bg-[#18181b] border border-white/10 rounded-3xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center">
              <PackagePlus className="w-5 h-5" />
            </div>
            <h2 className="text-lg font-bold text-white">
              {initialItem ? 'Edit Pantry Item' : 'Add Pantry Item'}
            </h2>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-full text-gray-400 hover:text-white hover:bg-white/10 transition-colors"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-gray-400 mb-1.5">
              Item Name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => handleNameChange(e.target.value)}
              placeholder="e.g. Onions, Rice, Milk, Chicken..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
              autoFocus
            />
            {fuzzySuggestion && (
              <button
                type="button"
                onClick={applyFuzzySuggestion}
                className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-fuchsia-500/15 text-fuchsia-300 border border-fuchsia-500/25 hover:bg-fuchsia-500/25 transition-colors"
              >
                <Sparkles className="w-3 h-3" />
                <span>
                  Did you mean <strong className="text-white">{fuzzySuggestion.item.canonicalName}</strong>
                  {fuzzySuggestion.parsedQty
                    ? ` · ${fuzzySuggestion.parsedQty.quantity} ${fuzzySuggestion.parsedQty.baseUnit}`
                    : ''}
                  ?
                </span>
                <span className="text-[9px] font-mono opacity-75">Wasm</span>
              </button>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-400 mb-1.5">
              Category
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {PANTRY_CATEGORIES.map((catId) => {
                const meta = PANTRY_CATEGORY_META[catId];
                const active = category === catId;
                return (
                  <button
                    key={catId}
                    type="button"
                    onClick={() => setCategory(catId)}
                    className={`px-2.5 py-2 rounded-xl text-xs font-semibold border transition-all text-left ${
                      active
                        ? meta.badgeClass
                        : 'bg-white/5 text-gray-400 border-white/5 hover:border-white/15 hover:text-white'
                    }`}
                  >
                    {meta.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-gray-400 mb-1.5">
                Quantity (optional)
              </label>
              <input
                type="number"
                min="0"
                step="any"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                placeholder="e.g. 1000"
                className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-400 mb-1.5">
                Unit
              </label>
              <select
                value={unit}
                onChange={(e) => setUnit(e.target.value as PantryBaseUnit)}
                className="w-full px-3 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
              >
                {UNITS.map((u) => (
                  <option key={u.value} value={u.value} className="bg-[#18181b]">
                    {u.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-400 mb-1.5">
              Stock Status
            </label>
            <div className="grid grid-cols-3 gap-2">
              {STATUS_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setStatus(opt.value)}
                  className={`py-2 px-2 rounded-xl text-xs font-semibold border transition-all ${
                    status === opt.value
                      ? opt.activeClass
                      : 'bg-white/5 text-gray-400 border-white/5 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 items-center">
            <div>
              <label className="block text-xs font-semibold text-gray-400 mb-1.5">
                Last Price ₹ (optional)
              </label>
              <input
                type="number"
                min="0"
                step="any"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="e.g. 60"
                className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
              />
            </div>

            <label className="flex items-center gap-2.5 mt-5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={isStaple}
                onChange={(e) => setIsStaple(e.target.checked)}
                className="w-4 h-4 rounded border-white/20 bg-black/40 accent-emerald-500"
              />
              <span className="text-xs font-medium text-gray-300">
                Regular staple item
              </span>
            </label>
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-400 mb-1.5">
              Notes (optional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Brand preference, storage location..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl text-sm font-medium text-gray-400 hover:text-white hover:bg-white/5 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold transition-all disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Saving...' : initialItem ? 'Update Item' : 'Save Item'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
