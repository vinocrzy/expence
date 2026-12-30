'use client';

import { useState, useRef } from 'react';
import {
  X,
  Upload,
  Download,
  Plus,
  Trash2,
  AlertCircle,
  Package,
  FileSpreadsheet,
} from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { addStockTransaction } from '../lib/portfolio/repository';
import Select from './ui/Select';
import type { Exchange, TransactionType } from '../lib/portfolio/types';
import { getHouseholdId } from '../lib/localdb-services';

interface BulkStockImportProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

interface ImportRow {
  id: string;
  type: TransactionType;
  exchange: Exchange;
  symbol: string;
  quantity: string;
  avgPrice: string;
  charges: string;
  date: string;
  notes: string;
}

function newRow(): ImportRow {
  return {
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    type: 'BUY',
    exchange: 'NSE',
    symbol: '',
    quantity: '',
    avgPrice: '',
    charges: '0',
    date: new Date().toISOString().split('T')[0],
    notes: '',
  };
}

/**
 * Parse a simple CSV line supporting quoted values.
 */
function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

/**
 * Parse CSV text into ImportRow[].
 * Supports:
 *  - Header-mapped CSV (Symbol, Quantity, Price/Average Price, Type, Exchange, Charges, Date, Notes)
 *  - Legacy 5-column template (Symbol, Quantity, Average Price, Date, Notes)
 */
function parsePortfolioCsv(text: string): ImportRow[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const firstCols = parseCsvLine(lines[0]).map((c) => c.toLowerCase());
  const hasHeader =
    firstCols.some((c) => c.includes('symbol')) || firstCols.some((c) => c.includes('qty'));

  const dataLines = hasHeader ? lines.slice(1) : lines;
  const colIdx = (names: string[]): number => {
    if (!hasHeader) return -1;
    return firstCols.findIndex((c) => names.some((n) => c === n || c.includes(n)));
  };

  const idxSymbol = hasHeader ? colIdx(['symbol', 'scrip', 'ticker']) : 0;
  const idxQty = hasHeader ? colIdx(['quantity', 'qty', 'units']) : 1;
  const idxPrice = hasHeader ? colIdx(['average price', 'price', 'rate', 'avg']) : 2;
  const idxDate = hasHeader ? colIdx(['date', 'trade date']) : 3;
  const idxNotes = hasHeader ? colIdx(['notes', 'remark', 'comment']) : 4;
  const idxType = hasHeader ? colIdx(['type', 'side', 'action']) : -1;
  const idxExchange = hasHeader ? colIdx(['exchange', 'exch', 'mkt']) : -1;
  const idxCharges = hasHeader ? colIdx(['charge', 'brokerage', 'fee', 'tax']) : -1;

  const today = new Date().toISOString().split('T')[0];

  return dataLines
    .map((line) => {
      const cols = parseCsvLine(line);
      const rawSymbol = (idxSymbol >= 0 ? cols[idxSymbol] : '') ?? '';
      if (!rawSymbol) return null;

      const rawType = ((idxType >= 0 ? cols[idxType] : '') ?? 'BUY').toUpperCase();
      const validTypes: TransactionType[] = ['BUY', 'SELL', 'BONUS', 'SPLIT', 'DIVIDEND', 'RIGHTS'];
      const type: TransactionType = validTypes.includes(rawType as TransactionType)
        ? (rawType as TransactionType)
        : 'BUY';

      const rawExch = ((idxExchange >= 0 ? cols[idxExchange] : '') ?? 'NSE').toUpperCase();
      const exchange: Exchange = rawExch.includes('BSE') || rawExch === 'BO' ? 'BSE' : 'NSE';

      return {
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
        type,
        exchange,
        symbol: rawSymbol.replace(/\.(NS|BO)$/i, '').toUpperCase(),
        quantity: ((idxQty >= 0 ? cols[idxQty] : '') ?? '').replace(/[,\s]/g, ''),
        avgPrice: ((idxPrice >= 0 ? cols[idxPrice] : '') ?? '').replace(/[,\s₹]/g, ''),
        charges: ((idxCharges >= 0 ? cols[idxCharges] : '') ?? '0').replace(/[,\s₹]/g, '') || '0',
        date: (idxDate >= 0 ? cols[idxDate] : '') || today,
        notes: (idxNotes >= 0 ? cols[idxNotes] : '') ?? '',
      } as ImportRow;
    })
    .filter((r): r is ImportRow => r !== null);
}

export default function BulkStockImport({ isOpen, onClose, onSuccess }: BulkStockImportProps) {
  const [rows, setRows] = useState<ImportRow[]>([newRow()]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [uploadStatus, setUploadStatus] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const addRow = () => setRows((r) => [...r, newRow()]);
  const removeRow = (id: string) => {
    if (rows.length > 1) setRows((r) => r.filter((x) => x.id !== id));
  };
  const update = (id: string, field: keyof ImportRow, value: string) =>
    setRows((r) => r.map((x) => (x.id === id ? { ...x, [field]: value } : x)));

  const validCount = rows.filter((h) => h.symbol && h.quantity && h.avgPrice).length;

  const handleCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setError('');
    setUploadStatus('');
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parsePortfolioCsv(text);
      if (parsed.length === 0) {
        setError('No valid rows found in CSV. Check column headers.');
        return;
      }
      setRows(parsed);
      setUploadStatus(`Loaded ${parsed.length} row${parsed.length === 1 ? '' : 's'} from ${file.name}`);
    } catch {
      setError('Failed to read CSV file');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleImport = async () => {
    setError('');
    setLoading(true);
    try {
      const householdId = await getHouseholdId();
      let successCount = 0;

      for (const row of rows) {
        if (!row.symbol || !row.quantity || !row.avgPrice) continue;
        const qty = parseFloat(row.quantity);
        const price = parseFloat(row.avgPrice);
        const charges = Math.max(0, parseFloat(row.charges) || 0);

        if (isNaN(qty) || qty <= 0) throw new Error(`Invalid quantity for ${row.symbol}`);
        if (isNaN(price) || price < 0) throw new Error(`Invalid price for ${row.symbol}`);

        await addStockTransaction({
          type: row.type,
          symbol: row.symbol.trim().toUpperCase(),
          exchange: row.exchange,
          quantity: qty,
          price,
          charges,
          chargesMode: 'MANUAL',
          date: row.date,
          householdId,
          notes: row.notes || 'Portfolio import',
        });
        successCount++;
      }

      if (successCount === 0) throw new Error('No valid entries to import');
      onSuccess?.();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to import holdings');
    } finally {
      setLoading(false);
    }
  };

  const downloadTemplate = () => {
    const csv = `Type,Exchange,Symbol,Quantity,Price,Charges,Date,Notes
BUY,NSE,RELIANCE,10,2450.50,29.10,2024-01-15,Existing holding
BUY,NSE,TCS,5,3680.00,21.85,2024-02-01,Existing holding
SELL,NSE,RELIANCE,3,2900.00,25.20,2025-03-10,Partial profit booking`;
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'stock_import_template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
          <motion.div
            className="absolute inset-0 bg-black/70 backdrop-blur-sm"
            onClick={onClose}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          />

          <motion.div
            className="relative bg-[#1c1c1e]/98 backdrop-blur-2xl w-full sm:max-w-xl sm:rounded-3xl rounded-t-3xl max-h-[94vh] flex flex-col shadow-2xl border border-white/8 overflow-hidden"
            initial={{ y: 56, opacity: 0, scale: 0.98 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 64, opacity: 0, scale: 0.985 }}
            transition={{ type: 'spring', stiffness: 300, damping: 30, mass: 0.85 }}
          >
            <div className="sm:hidden flex justify-center pt-3 pb-1 shrink-0">
              <div className="h-1 w-10 bg-white/20 rounded-full" />
            </div>

            <div className="shrink-0 border-b border-white/5 px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-2xl bg-blue-500/15 border border-blue-500/25 flex items-center justify-center">
                  <Upload className="h-5 w-5 text-blue-400" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-white">Import Portfolio / Trades</h2>
                  <p className="text-xs text-zinc-500">Upload CSV or add rows manually</p>
                </div>
              </div>
              <button
                onClick={onClose}
                className="text-zinc-400 hover:text-white p-2 hover:bg-white/8 border border-white/5 rounded-xl transition"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">
              <div className="p-5 space-y-4">
                {/* Upload CSV + Template */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex items-center justify-center gap-2 px-4 py-3 bg-blue-500/15 border border-blue-500/30 rounded-2xl text-sm font-semibold text-blue-300 hover:bg-blue-500/25 transition"
                  >
                    <FileSpreadsheet className="h-4 w-4" />
                    Upload CSV File
                  </button>
                  <button
                    type="button"
                    onClick={downloadTemplate}
                    className="flex items-center justify-center gap-2 px-4 py-3 bg-black/30 border border-white/10 rounded-2xl text-sm font-medium text-zinc-300 hover:bg-white/5 transition"
                  >
                    <Download className="h-4 w-4" />
                    Download Template
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".csv,text/csv"
                    onChange={handleCsvUpload}
                    className="hidden"
                  />
                </div>

                {uploadStatus && (
                  <div className="bg-emerald-500/10 border border-emerald-500/25 rounded-2xl px-4 py-2.5 text-xs text-emerald-300">
                    {uploadStatus}
                  </div>
                )}

                {error && (
                  <div className="bg-rose-500/10 border border-rose-500/25 rounded-2xl px-4 py-3 flex items-center gap-2 text-sm text-rose-400">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    {error}
                  </div>
                )}

                {/* Rows */}
                <div className="space-y-3">
                  {rows.map((row, idx) => (
                    <div
                      key={row.id}
                      className="bg-black/25 border border-white/8 rounded-2xl p-4 space-y-3"
                    >
                      <div className="flex items-center gap-2">
                        <span className="shrink-0 h-6 w-6 rounded-lg bg-blue-600/20 text-blue-400 text-xs font-bold flex items-center justify-center">
                          {idx + 1}
                        </span>
                        <Select
                          value={row.type}
                          onChange={(val) => update(row.id, 'type', val)}
                          searchable={false}
                          minMenuWidth={110}
                          options={[
                            { value: 'BUY', label: 'BUY' },
                            { value: 'SELL', label: 'SELL' },
                            { value: 'RIGHTS', label: 'RIGHTS' },
                          ]}
                          className="bg-black/40 border border-white/10 rounded-xl px-2.5 py-2 text-xs text-white font-semibold shrink-0"
                        />
                        <Select
                          value={row.exchange}
                          onChange={(val) => update(row.id, 'exchange', val)}
                          searchable={false}
                          minMenuWidth={95}
                          options={[
                            { value: 'NSE', label: 'NSE' },
                            { value: 'BSE', label: 'BSE' },
                          ]}
                          className="bg-black/40 border border-white/10 rounded-xl px-2.5 py-2 text-xs text-white font-semibold shrink-0"
                        />
                        <input
                          type="text"
                          value={row.symbol}
                          onChange={(e) => update(row.id, 'symbol', e.target.value.toUpperCase())}
                          placeholder="SYMBOL"
                          className="flex-1 min-w-0 bg-black/30 border border-white/10 rounded-xl px-3 py-2 text-white font-mono font-semibold text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                        <button
                          type="button"
                          onClick={() => removeRow(row.id)}
                          disabled={rows.length === 1}
                          className="shrink-0 p-2 rounded-xl text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 disabled:opacity-25 transition"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label className="text-[11px] text-zinc-500 block mb-1">Qty *</label>
                          <input
                            type="number"
                            value={row.quantity}
                            onChange={(e) => update(row.id, 'quantity', e.target.value)}
                            placeholder="10"
                            step="0.0001"
                            className="w-full bg-black/30 border border-white/8 rounded-xl px-2.5 py-2 text-white text-xs font-mono"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] text-zinc-500 block mb-1">Price (₹) *</label>
                          <input
                            type="number"
                            value={row.avgPrice}
                            onChange={(e) => update(row.id, 'avgPrice', e.target.value)}
                            placeholder="2450"
                            step="0.01"
                            className="w-full bg-black/30 border border-white/8 rounded-xl px-2.5 py-2 text-white text-xs font-mono"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] text-zinc-500 block mb-1">Charges (₹)</label>
                          <input
                            type="number"
                            value={row.charges}
                            onChange={(e) => update(row.id, 'charges', e.target.value)}
                            placeholder="0"
                            step="0.01"
                            className="w-full bg-black/30 border border-white/8 rounded-xl px-2.5 py-2 text-white text-xs font-mono"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="date"
                          value={row.date}
                          onChange={(e) => update(row.id, 'date', e.target.value)}
                          className="w-full box-border bg-black/30 border border-white/8 rounded-xl px-2.5 py-2 text-white text-xs appearance-none"
                          style={{ colorScheme: 'dark' }}
                        />
                        <input
                          type="text"
                          value={row.notes}
                          onChange={(e) => update(row.id, 'notes', e.target.value)}
                          placeholder="Notes (optional)"
                          className="w-full bg-black/30 border border-white/8 rounded-xl px-2.5 py-2 text-white text-xs"
                        />
                      </div>
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={addRow}
                  className="w-full py-3.5 border-2 border-dashed border-white/10 rounded-2xl text-zinc-400 hover:text-blue-400 hover:border-blue-500/30 transition flex items-center justify-center gap-2 text-sm font-medium"
                >
                  <Plus className="h-4 w-4" />
                  Add Another Row
                </button>
              </div>
            </div>

            <div className="shrink-0 border-t border-white/5 bg-[#1c1c1e]/98 px-5 py-4 flex gap-3">
              <button
                type="button"
                onClick={onClose}
                disabled={loading}
                className="flex-1 py-3.5 bg-black/30 border border-white/10 text-zinc-300 rounded-2xl font-semibold transition active:scale-[0.98] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                onClick={handleImport}
                disabled={loading || validCount === 0}
                className="flex-1 py-3.5 bg-gradient-to-br from-blue-500 to-purple-600 text-white rounded-2xl font-semibold transition active:scale-[0.98] disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {loading ? (
                  <>
                    <div className="h-4 w-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    Importing…
                  </>
                ) : (
                  <>
                    <Package className="h-4 w-4" />
                    Import {validCount > 0 ? `${validCount} ` : ''}Row{validCount !== 1 ? 's' : ''}
                  </>
                )}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
