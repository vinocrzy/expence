'use client';

import { useState, useRef, useEffect } from 'react';
import {
  Camera,
  FileText,
  Upload,
  Loader2,
  Sparkles,
  Cpu,
  AlertCircle,
} from 'lucide-react';
import { runReceiptOcrWasm } from '../lib/wasm/receipt-ocr';
import {
  buildSplitsFromReceiptItems,
  parseReceiptTextWasm,
} from '../lib/wasm/receipt-wasm';
import {
  parseTransactionSmart,
  type ExtractedPantryItem,
  type ParseResult,
} from '../lib/wasm/smart-add-wasm';
import type { Category } from '../lib/db-types';
import { formatPantryQuantity } from '../lib/pantry-parser';

type Mode = 'PHOTO' | 'TEXT';

interface TransactionBillImportProps {
  categories: string[];
  categoryObjects?: Category[];
  accounts: string[];
  recentTransactions?: Array<{
    description?: string;
    categoryName?: string;
    accountName?: string;
  }>;
  onExtracted: (data: ParseResult & { fromBill?: boolean }) => void;
}

export default function TransactionBillImport({
  categories,
  categoryObjects,
  accounts,
  recentTransactions,
  onExtracted,
}: TransactionBillImportProps) {
  const [mode, setMode] = useState<Mode>('PHOTO');
  const [rawText, setRawText] = useState('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [imageName, setImageName] = useState('');
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusText, setStatusText] = useState('');
  const [error, setError] = useState('');
  const [ocrText, setOcrText] = useState('');
  const [ocrConfidence, setOcrConfidence] = useState<number | null>(null);
  const [showRawText, setShowRawText] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      if (imagePreview) URL.revokeObjectURL(imagePreview);
    };
  }, [imagePreview]);

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Please select a PNG, JPG, or WebP image.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('Image is larger than 10 MB.');
      return;
    }
    setError('');
    setOcrText('');
    setOcrConfidence(null);
    setImageFile(file);
    setImageName(file.name);
    if (imagePreview) URL.revokeObjectURL(imagePreview);
    setImagePreview(URL.createObjectURL(file));
  };

  const processBillText = async (text: string) => {
    setStatusText('Extracting bill details with Blood Wasm…');
    // Run both grocery receipt parser and general transaction parser in parallel
    const [receipt, smart] = await Promise.all([
      parseReceiptTextWasm(text),
      parseTransactionSmart(text, { categories, accounts, recentTransactions }),
    ]);

    const pantryItems: ExtractedPantryItem[] | undefined =
      receipt.items.length > 0
        ? receipt.items.map((i) => ({
            canonicalName: i.canonicalName,
            pantryCategory: i.pantryCategory,
            quantity: i.quantity,
            baseUnit: i.baseUnit,
            rawQuantity: i.rawQuantity,
            price: i.price,
          }))
        : smart?.pantryItems;

    const amount = receipt.totalAmount ?? smart?.amount;
    const date = receipt.date ?? smart?.date;

    // Build concise description
    let description = smart?.description;
    if (receipt.items.length > 0) {
      const prefix = receipt.storeName ? `${receipt.storeName}: ` : '';
      const preview = receipt.items
        .slice(0, 4)
        .map((i) => {
          const q = formatPantryQuantity(i.quantity, i.baseUnit);
          return q ? `${q} ${i.canonicalName}` : i.canonicalName;
        })
        .join(', ');
      const extra = receipt.items.length > 4 ? ` +${receipt.items.length - 4} more` : '';
      description = `${prefix}${preview}${extra}`;
    } else if (receipt.storeName && description && !description.toLowerCase().includes(receipt.storeName.toLowerCase())) {
      description = `${receipt.storeName}: ${description}`;
    }

    // Prefer a grocery category when grocery items were detected
    let categoryName = smart?.categoryName;
    if (!categoryName && receipt.items.length > 0) {
      categoryName = categories.find((c) => /grocer|kirana|provision|supermarket|veg/i.test(c));
    }

    // Build split lines from itemized receipt prices (or pass through smart split bills)
    const fallbackCategoryObjects: Category[] =
      categoryObjects && categoryObjects.length > 0
        ? categoryObjects
        : categories.map((name, idx) => ({
            id: `cat-${idx}`,
            name,
            type: 'EXPENSE' as const,
            householdId: '',
          }));
    const receiptSplits = buildSplitsFromReceiptItems(
      receipt,
      fallbackCategoryObjects,
      categoryName,
    );
    const splits =
      receiptSplits && receiptSplits.length >= 2
        ? receiptSplits
        : smart?.isSplit && smart.splits && smart.splits.length >= 2
          ? smart.splits
          : undefined;
    const isSplit = Boolean(splits && splits.length >= 2);
    const resolvedAmount =
      amount ??
      (splits ? Math.round(splits.reduce((s, item) => s + item.amount, 0) * 100) / 100 : undefined);

    if (!resolvedAmount && !pantryItems?.length && !categoryName) {
      return null;
    }

    return {
      amount: resolvedAmount,
      date,
      description,
      type: (receipt.items.length > 0 ? 'EXPENSE' : smart?.type || 'EXPENSE') as ParseResult['type'],
      categoryName,
      accountName: smart?.accountName,
      transferAccountName: smart?.transferAccountName,
      isSplit: isSplit || undefined,
      splits,
      pantryItems,
      confidence: smart?.confidence,
      source: smart?.source,
      fromBill: true,
    };
  };

  const handleScan = async () => {
    setError('');
    setProgress(0);
    setStatusText('');

    if (mode === 'PHOTO' && !imageFile) {
      setError('Upload a receipt photo or screenshot first.');
      return;
    }
    if (mode === 'TEXT' && !rawText.trim()) {
      setError('Paste your bill text or grocery list first.');
      return;
    }

    setScanning(true);
    try {
      let textToParse = rawText.trim();

      if (mode === 'PHOTO' && imageFile) {
        const ocr = await runReceiptOcrWasm(imageFile, (u) => {
          setStatusText(u.status);
          setProgress(u.progress);
        });
        setOcrText(ocr.rawText);
        setOcrConfidence(ocr.confidence);
        textToParse = ocr.rawText;

        if (!textToParse) {
          setError('No readable text found. Try a clearer photo or paste the bill text.');
          return;
        }
      }

      const result = await processBillText(textToParse);
      if (!result) {
        if (mode === 'PHOTO') setShowRawText(true);
        setError('Could not detect a bill amount or items. Review the scanned text or edit it below.');
        return;
      }

      onExtracted(result);
    } catch (err) {
      console.error(err);
      setError(
        mode === 'PHOTO'
          ? 'Could not scan image. Check your connection for the first-time OCR model download, or paste text instead.'
          : 'Failed to parse bill text.',
      );
    } finally {
      setScanning(false);
      setProgress(0);
      setStatusText('');
    }
  };

  return (
    <div className="rounded-2xl bg-gradient-to-br from-emerald-950/35 to-purple-950/30 border border-white/10 p-3.5 space-y-3">
      {/* Header + Mode Switch */}
      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex rounded-xl bg-black/40 p-0.5 border border-white/10">
          <button
            type="button"
            onClick={() => { setMode('PHOTO'); setError(''); }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all ${
              mode === 'PHOTO' ? 'bg-white/15 text-white' : 'text-gray-400 hover:text-white'
            }`}
          >
            <Camera className="w-3 h-3" /> Photo / Bill
          </button>
          <button
            type="button"
            onClick={() => { setMode('TEXT'); setError(''); }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all ${
              mode === 'TEXT' ? 'bg-white/15 text-white' : 'text-gray-400 hover:text-white'
            }`}
          >
            <FileText className="w-3 h-3" /> Paste Text
          </button>
        </div>

        <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-300/90">
          <Cpu className="w-3 h-3" />
          {mode === 'PHOTO' ? 'Wasm OCR' : 'Blood Wasm'}
        </span>
      </div>

      {mode === 'PHOTO' ? (
        <div className="space-y-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleFile}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full rounded-xl border border-dashed border-white/15 hover:border-emerald-400/50 bg-black/30 px-3 py-3.5 flex items-center gap-3 transition-colors text-left"
          >
            {imagePreview ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={imagePreview}
                  alt="Bill preview"
                  className="w-12 h-12 rounded-lg object-cover border border-white/10 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-white truncate">{imageName}</p>
                  <p className="text-[11px] text-gray-400">Tap to change photo</p>
                </div>
              </>
            ) : (
              <>
                <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-300 flex items-center justify-center shrink-0">
                  <Upload className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-white">Upload bill photo or screenshot</p>
                  <p className="text-[11px] text-gray-500">Grocery, dining, fuel, or utility bills · 100% on-device</p>
                </div>
              </>
            )}
          </button>

          {scanning && statusText && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-emerald-300">{statusText}</span>
                <span className="font-mono text-gray-400">{Math.round(progress * 100)}%</span>
              </div>
              <div className="h-1 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-purple-400 transition-all duration-200"
                  style={{ width: `${Math.max(5, Math.round(progress * 100))}%` }}
                />
              </div>
            </div>
          )}

          {ocrText && !scanning && (
            <div className="rounded-xl bg-black/30 border border-white/10 p-2.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={() => setShowRawText((p) => !p)}
                  className="text-gray-300 hover:text-white font-medium"
                >
                  {showRawText ? 'Hide' : 'View'} scanned text
                  {ocrConfidence !== null ? ` (${ocrConfidence}%)` : ''}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRawText(ocrText);
                    setMode('TEXT');
                    setError('');
                  }}
                  className="text-emerald-400 hover:text-emerald-300 font-semibold"
                >
                  Edit text →
                </button>
              </div>
              {showRawText && (
                <pre className="text-[10px] font-mono text-gray-400 whitespace-pre-wrap max-h-24 overflow-y-auto custom-scrollbar">
                  {ocrText}
                </pre>
              )}
            </div>
          )}
        </div>
      ) : (
        <textarea
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          rows={3}
          placeholder={'Paste receipt or bill text, e.g.\nZepto\n2kg Onion ₹80\n1L Milk ₹54\nTotal: ₹134'}
          className="w-full rounded-xl bg-black/40 border border-white/10 px-3 py-2 text-xs text-white placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-emerald-400/50 resize-none"
        />
      )}

      {error && (
        <p className="flex items-start gap-1.5 text-[11px] text-rose-300">
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          {error}
        </p>
      )}

      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] text-gray-500">
          {mode === 'PHOTO' ? 'First scan caches ~4 MB OCR model' : 'Auto-fills amount, splits, category & pantry'}
        </span>
        <button
          type="button"
          onClick={handleScan}
          disabled={scanning || (mode === 'PHOTO' ? !imageFile : !rawText.trim())}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-all disabled:opacity-40 shrink-0"
        >
          {scanning ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Scanning…
            </>
          ) : (
            <>
              <Sparkles className="w-3.5 h-3.5" /> {mode === 'PHOTO' ? 'Scan & Fill' : 'Parse & Fill'}
            </>
          )}
        </button>
      </div>
    </div>
  );
}
