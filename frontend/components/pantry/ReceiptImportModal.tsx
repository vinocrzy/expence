'use client';

import { useState, useEffect, useRef } from 'react';
import {
  X,
  FileText,
  Camera,
  Upload,
  Sparkles,
  Loader2,
  CheckCircle2,
  Receipt,
  Cpu,
} from 'lucide-react';
import {
  formatPantryQuantity,
  PANTRY_CATEGORY_META,
} from '@/lib/pantry-parser';
import {
  parseReceiptTextWasm,
  warmReceiptWasm,
} from '@/lib/wasm/receipt-wasm';
import { runReceiptOcrWasm } from '@/lib/wasm/receipt-ocr';
import { pantryService, type IngestItemInput } from '@/lib/pantry-service';
import { getHouseholdId, transactionService } from '@/lib/localdb-services';
import { events, EVENTS } from '@/lib/events';
import Select from '@/components/ui/Select';
import type { Account, Category, CreditCard, Transaction } from '@/lib/db-types';

type ImportTab = 'TEXT' | 'IMAGE';

interface ReceiptImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  categories: Category[];
  accounts: Account[];
  creditCards?: CreditCard[];
  onImported?: (summary: { itemCount: number; recordedExpense: boolean }) => void;
}

interface PreviewItem extends IngestItemInput {
  selected: boolean;
}

export default function ReceiptImportModal({
  isOpen,
  onClose,
  categories,
  accounts,
  creditCards = [],
  onImported,
}: ReceiptImportModalProps) {
  const [tab, setTab] = useState<ImportTab>('TEXT');
  const [rawText, setRawText] = useState('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [imageName, setImageName] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [parsing, setParsing] = useState(false);
  const [ocrStatus, setOcrStatus] = useState('');
  const [ocrProgress, setOcrProgress] = useState(0);
  const [ocrRawText, setOcrRawText] = useState('');
  const [ocrConfidence, setOcrConfidence] = useState<number | null>(null);
  const [showOcrText, setShowOcrText] = useState(false);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [wasmReady, setWasmReady] = useState(false);
  const [parseEngine, setParseEngine] = useState<'wasm' | 'ts-fallback' | null>(null);
  const [lastUsedOcr, setLastUsedOcr] = useState(false);

  const [items, setItems] = useState<PreviewItem[]>([]);
  const [storeName, setStoreName] = useState('');
  const [receiptDate, setReceiptDate] = useState(new Date().toISOString().split('T')[0]);
  const [totalAmount, setTotalAmount] = useState('');

  const [recordExpense, setRecordExpense] = useState(true);
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState('');

  const expenseCategories = categories.filter((c) => !c.type || c.type === 'EXPENSE');
  const paymentOptions = [
    ...accounts.map((a) => ({ id: a.id, label: `${a.name} (${a.currency})` })),
    ...creditCards.map((c) => ({ id: c.id, label: `${c.name || c.bankName || 'Credit Card'} (Card)` })),
  ];

  useEffect(() => {
    if (!isOpen) return;
    setTab('TEXT');
    setError('');
    setItems([]);
    setRawText('');
    setImageFile(null);
    setImagePreview(null);
    setImageName('');
    setOcrStatus('');
    setOcrProgress(0);
    setOcrRawText('');
    setOcrConfidence(null);
    setShowOcrText(false);
    setParseEngine(null);
    setLastUsedOcr(false);
    setStoreName('');
    setReceiptDate(new Date().toISOString().split('T')[0]);
    setTotalAmount('');

    let active = true;
    warmReceiptWasm().then(({ pantryReady, smartAddReady }) => {
      if (active) setWasmReady(pantryReady || smartAddReady);
    });

    const groceryCat = expenseCategories.find((c) =>
      /grocer|veg|kirana|provision|supermarket/i.test(c.name),
    );
    setSelectedCategoryId(groceryCat?.id || expenseCategories[0]?.id || '');
    setSelectedAccountId(paymentOptions[0]?.id || '');
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // Clean up object URLs on change/unmount
  useEffect(() => {
    return () => {
      if (imagePreview) URL.revokeObjectURL(imagePreview);
    };
  }, [imagePreview]);

  if (!isOpen) return null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Please select a valid image file (PNG, JPG, or WebP).');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('Image is larger than 10 MB. Please upload a smaller screenshot or photo.');
      return;
    }

    setError('');
    setItems([]);
    setOcrRawText('');
    setOcrConfidence(null);
    setImageFile(file);
    setImageName(file.name);
    if (imagePreview) URL.revokeObjectURL(imagePreview);
    setImagePreview(URL.createObjectURL(file));
  };

  const handleParse = async () => {
    setError('');
    setOcrStatus('');
    setOcrProgress(0);
    setLastUsedOcr(false);

    if (tab === 'TEXT' && !rawText.trim()) {
      setError('Paste your bill text, order summary, or grocery list first.');
      return;
    }
    if (tab === 'IMAGE' && !imageFile) {
      setError('Upload a receipt photo or order screenshot first.');
      return;
    }

    setParsing(true);
    try {
      let textToParse = rawText;

      if (tab === 'IMAGE' && imageFile) {
        const ocr = await runReceiptOcrWasm(imageFile, ({ status, progress }) => {
          setOcrStatus(status);
          setOcrProgress(progress);
        });
        setOcrRawText(ocr.rawText);
        setOcrConfidence(ocr.confidence);
        setLastUsedOcr(true);
        textToParse = ocr.rawText;

        if (!textToParse.trim()) {
          setError(
            'No readable text detected in this image. Try a clearer, well-lit photo or switch to Paste Text.',
          );
          return;
        }
      }

      setOcrStatus('Parsing items with Blood Wasm…');
      const parsed = await parseReceiptTextWasm(textToParse);
      if (parsed.items.length > 0) {
        setParseEngine(parsed.engine);
        setItems(parsed.items.map((p) => ({ ...p, selected: true })));
        if (parsed.storeName) setStoreName(parsed.storeName);
        if (parsed.date) setReceiptDate(parsed.date);
        if (parsed.totalAmount && parsed.totalAmount > 0) {
          setTotalAmount(String(parsed.totalAmount));
        }
        return;
      }

      if (tab === 'IMAGE') {
        setShowOcrText(true);
        setError(
          'Text was scanned, but no known grocery items matched. Inspect the OCR text below or switch to Paste Text to edit it.',
        );
      } else {
        setError(
          'No grocery items recognized. Try listing items with commas or quantities (e.g. "2kg rice, 1kg onion, 500ml milk").',
        );
      }
    } catch (err) {
      console.error(err);
      setError(
        tab === 'IMAGE'
          ? 'Wasm OCR failed to scan this image. Check your connection for the first-time model download or use Paste Text.'
          : 'Failed to parse receipt text. Please try again.',
      );
    } finally {
      setParsing(false);
      setOcrStatus('');
      setOcrProgress(0);
    }
  };

  const handleEditOcrInTextTab = () => {
    setRawText(ocrRawText);
    setTab('TEXT');
    setError('');
  };

  const toggleItem = (idx: number) => {
    setItems((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, selected: !item.selected } : item)),
    );
  };

  const handleSave = async () => {
    const selectedItems = items.filter((i) => i.selected);
    if (selectedItems.length === 0) {
      setError('Select at least one item to add to your pantry.');
      return;
    }

    const parsedTotal = Number(totalAmount);
    const shouldCreateTx =
      recordExpense && Number.isFinite(parsedTotal) && parsedTotal > 0 && Boolean(selectedAccountId);

    setSaving(true);
    setError('');
    try {
      const householdId = await getHouseholdId();
      let linkedTx: Transaction | undefined;

      if (shouldCreateTx) {
        const descPrefix = storeName.trim() ? `${storeName.trim()}: ` : '';
        const descItems = selectedItems
          .slice(0, 6)
          .map((i) => {
            const q = formatPantryQuantity(i.quantity, i.baseUnit);
            return q ? `${q} ${i.canonicalName}` : i.canonicalName;
          })
          .join(', ');
        const description = `${descPrefix}${descItems}${selectedItems.length > 6 ? ` +${selectedItems.length - 6} more` : ''}`;

        linkedTx = await transactionService.create({
          amount: parsedTotal,
          type: 'EXPENSE',
          description,
          date: new Date(receiptDate).toISOString(),
          accountId: selectedAccountId,
          categoryId: selectedCategoryId || undefined,
        });
        events.emit(EVENTS.TRANSACTIONS_CHANGED);
        events.emit(EVENTS.ACCOUNTS_CHANGED);
        events.emit(EVENTS.CREDIT_CARDS_CHANGED);
      }

      if (linkedTx) {
        await pantryService.ingestTransactionItems(householdId, linkedTx, selectedItems, {
          source: 'AUTO_TX',
        });
      } else {
        for (const item of selectedItems) {
          await pantryService.addOrMergeManualItem(householdId, {
            canonicalName: item.canonicalName,
            pantryCategory: item.pantryCategory,
            quantity: item.quantity,
            baseUnit: item.baseUnit,
            status: 'IN_STOCK',
            isStaple: item.isStaple,
            lastTotalPrice: item.price,
          });
        }
      }

      onImported?.({ itemCount: selectedItems.length, recordedExpense: Boolean(linkedTx) });
      onClose();
    } catch (err) {
      console.error(err);
      setError('Failed to save imported items. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const selectedCount = items.filter((i) => i.selected).length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
      <div className="w-full max-w-2xl bg-[#18181b] border border-white/10 rounded-3xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-purple-500/15 text-purple-400 flex items-center justify-center">
              <Receipt className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-bold text-white">Import Grocery Bill</h2>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border bg-emerald-500/10 text-emerald-300 border-emerald-500/25">
                  <Cpu className="w-3 h-3" />
                  {tab === 'IMAGE'
                    ? 'Wasm OCR · On-Device'
                    : wasmReady
                      ? 'Blood Wasm · Offline'
                      : 'Local Parser · Offline'}
                </span>
              </div>
              <p className="text-xs text-gray-400">
                Paste an order summary or scan a bill photo — 100% private &amp; on-device
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-full text-gray-400 hover:text-white hover:bg-white/10 transition-colors"
            aria-label="Close import modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 flex-1 custom-scrollbar">
          {/* Tabs */}
          <div className="grid grid-cols-2 gap-2 bg-black/40 p-1 rounded-xl border border-white/10">
            <button
              type="button"
              onClick={() => { setTab('TEXT'); setError(''); }}
              className={`flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-semibold transition-all ${
                tab === 'TEXT' ? 'bg-white/15 text-white' : 'text-gray-400 hover:text-white'
              }`}
            >
              <FileText className="w-3.5 h-3.5" /> Paste Text / List
            </button>
            <button
              type="button"
              onClick={() => { setTab('IMAGE'); setError(''); }}
              className={`flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-semibold transition-all ${
                tab === 'IMAGE' ? 'bg-white/15 text-white' : 'text-gray-400 hover:text-white'
              }`}
            >
              <Camera className="w-3.5 h-3.5" /> Screenshot / Photo
            </button>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs">
              {error}
            </div>
          )}

          {tab === 'TEXT' ? (
            <div className="space-y-2">
              <textarea
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                rows={4}
                placeholder={'Paste order summary or items, e.g.:\n2kg Onion ₹80\n1kg Tomato ₹40\n1L Aavin Milk ₹54\n12 Eggs ₹90\n500g Toor Dal ₹95'}
                className="w-full px-3.5 py-3 rounded-2xl bg-black/40 border border-white/10 text-sm text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-purple-500/40 resize-none"
              />
            </div>
          ) : (
            <div className="space-y-3">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileChange}
                className="hidden"
              />

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full rounded-2xl border-2 border-dashed border-white/15 hover:border-purple-500/50 bg-black/30 p-6 flex flex-col items-center justify-center gap-2 transition-colors"
              >
                {imagePreview ? (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={imagePreview}
                      alt="Receipt preview"
                      className="max-h-48 rounded-xl object-contain border border-white/10"
                    />
                    <span className="text-xs text-gray-400">{imageName} — click to replace</span>
                  </>
                ) : (
                  <>
                    <div className="w-11 h-11 rounded-2xl bg-purple-500/15 text-purple-300 flex items-center justify-center">
                      <Upload className="w-5 h-5" />
                    </div>
                    <p className="text-sm font-semibold text-white">Upload bill photo or screenshot</p>
                    <p className="text-xs text-gray-500">PNG, JPG, or WebP up to 10 MB · Scanned with Tesseract Wasm</p>
                  </>
                )}
              </button>

              <p className="text-[11px] text-gray-500">
                Runs privately in your browser (first scan downloads ~4 MB OCR language model, cached afterward).
              </p>

              {parsing && ocrStatus && (
                <div className="space-y-1.5 rounded-xl bg-black/40 border border-white/10 p-3">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-purple-300 font-medium">{ocrStatus}</span>
                    <span className="font-mono text-gray-400">{Math.round(ocrProgress * 100)}%</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-purple-500 to-emerald-400 transition-all duration-200"
                      style={{ width: `${Math.max(4, Math.round(ocrProgress * 100))}%` }}
                    />
                  </div>
                </div>
              )}

              {ocrRawText && !parsing && (
                <div className="rounded-xl bg-black/30 border border-white/10 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setShowOcrText((prev) => !prev)}
                      className="text-[11px] font-semibold text-gray-300 hover:text-white transition-colors"
                    >
                      {showOcrText ? 'Hide' : 'View'} scanned OCR text
                      {ocrConfidence !== null ? ` (${ocrConfidence}% conf.)` : ''}
                    </button>
                    <button
                      type="button"
                      onClick={handleEditOcrInTextTab}
                      className="text-[11px] font-semibold text-purple-400 hover:text-purple-300 transition-colors"
                    >
                      Edit &amp; re-parse →
                    </button>
                  </div>
                  {showOcrText && (
                    <pre className="text-[11px] font-mono text-gray-400 whitespace-pre-wrap max-h-32 overflow-y-auto custom-scrollbar">
                      {ocrRawText}
                    </pre>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleParse}
              disabled={parsing || (tab === 'TEXT' ? !rawText.trim() : !imageFile)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold transition-all disabled:opacity-40"
            >
              {parsing ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  {tab === 'IMAGE' ? 'Scanning receipt...' : 'Extracting items...'}
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  {tab === 'IMAGE' ? 'Scan & Extract Items' : 'Extract Items'}
                </>
              )}
            </button>
          </div>

          {/* Extracted Preview */}
          {items.length > 0 && (
            <div className="space-y-4 pt-2 border-t border-white/10">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                  Extracted Items ({selectedCount}/{items.length} selected)
                </h3>
                <span className="text-[10px] text-gray-400">
                  Parsed via{' '}
                  {lastUsedOcr
                    ? 'Tesseract Wasm OCR + Blood Wasm'
                    : parseEngine === 'wasm'
                      ? 'Blood Wasm (pantry + smart_add)'
                      : 'Offline Dictionary'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-1 custom-scrollbar">
                {items.map((item, idx) => {
                  const meta = PANTRY_CATEGORY_META[item.pantryCategory];
                  const qty = formatPantryQuantity(item.quantity, item.baseUnit);
                  return (
                    <button
                      key={`${item.canonicalName}-${idx}`}
                      type="button"
                      onClick={() => toggleItem(idx)}
                      className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border text-left transition-all ${
                        item.selected
                          ? 'bg-emerald-500/10 border-emerald-500/30'
                          : 'bg-black/30 border-white/5 opacity-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-semibold text-white truncate">
                            {item.canonicalName}
                          </span>
                          {qty && (
                            <span className="text-[11px] font-mono text-gray-300">{qty}</span>
                          )}
                        </div>
                        <span
                          className={`inline-block mt-1 px-1.5 py-0.5 rounded text-[10px] font-medium border ${meta.badgeClass}`}
                        >
                          {meta.shortLabel}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {item.price !== undefined && item.price > 0 && (
                          <span className="text-xs font-mono text-gray-300">
                            ₹{Math.round(item.price)}
                          </span>
                        )}
                        <CheckCircle2
                          className={`w-4 h-4 ${
                            item.selected ? 'text-emerald-400' : 'text-gray-600'
                          }`}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Optional Linked Expense Creation */}
              <div className="rounded-2xl bg-black/30 border border-white/10 p-3.5 space-y-3">
                <label className="flex items-center justify-between gap-2 cursor-pointer select-none">
                  <span className="text-xs font-semibold text-white">
                    Also record as an Expense transaction
                  </span>
                  <input
                    type="checkbox"
                    checked={recordExpense}
                    onChange={(e) => setRecordExpense(e.target.checked)}
                    className="w-4 h-4 rounded accent-emerald-500"
                  />
                </label>

                {recordExpense && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      value={storeName}
                      onChange={(e) => setStoreName(e.target.value)}
                      placeholder="Store (e.g. Zepto, DMart)"
                      className="px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-xs text-white placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-emerald-500/40"
                    />
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={totalAmount}
                      onChange={(e) => setTotalAmount(e.target.value)}
                      placeholder="Total ₹ amount"
                      className="px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-xs text-white font-mono placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-emerald-500/40"
                    />
                    <Select
                      value={selectedAccountId}
                      onChange={(val) => setSelectedAccountId(val)}
                      options={[
                        { value: '', label: 'Select Account' },
                        ...paymentOptions.map((opt) => ({
                          value: opt.id,
                          label: opt.label,
                        })),
                      ]}
                      className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-xs text-white focus:outline-none focus:ring-1 focus:ring-emerald-500/40"
                    />
                    <Select
                      value={selectedCategoryId}
                      onChange={(val) => setSelectedCategoryId(val)}
                      options={[
                        { value: '', label: 'Uncategorized' },
                        ...expenseCategories.map((c) => ({
                          value: c.id,
                          label: c.name,
                          icon: c.icon || undefined,
                        })),
                      ]}
                      className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-xs text-white focus:outline-none focus:ring-1 focus:ring-emerald-500/40"
                    />
                    <input
                      type="date"
                      value={receiptDate}
                      onChange={(e) => setReceiptDate(e.target.value)}
                      className="px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-xs text-white focus:outline-none focus:ring-1 focus:ring-emerald-500/40 sm:col-span-2"
                    />
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2.5 px-5 py-4 border-t border-white/10 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-sm font-medium text-gray-400 hover:text-white hover:bg-white/5"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving || selectedCount === 0}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold transition-all disabled:opacity-40"
          >
            <CheckCircle2 className="w-4 h-4" />
            {saving
              ? 'Saving...'
              : `Stock ${selectedCount > 0 ? `${selectedCount} ` : ''}Item${selectedCount === 1 ? '' : 's'}`}
          </button>
        </div>
      </div>
    </div>
  );
}
