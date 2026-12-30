'use client';

import { useState, useEffect } from 'react';
import { X, Save, Tag, Split } from 'lucide-react';
import { Transaction, Category } from '../lib/db-types';
import { transactionService } from '../lib/localdb-services';
import { events, EVENTS } from '../lib/events';
import { getSplitPreviewLabel } from '../lib/split-utils';
import Select from './ui/Select';

interface QuickEditModalProps {
  isOpen: boolean;
  onClose: () => void;
  transaction: Transaction | null;
  accounts: any[];
  categories: Category[];
  onSuccess: () => void;
  onSave?: (id: string, data: Partial<Transaction>) => Promise<any>;
  onEditFully?: (transaction: Transaction, options?: { startInSplit?: boolean }) => void;
}

export default function QuickEditModal({
  isOpen,
  onClose,
  transaction,
  categories,
  onSuccess,
  onSave,
  onEditFully
}: QuickEditModalProps) {
  const [categoryId, setCategoryId] = useState('');
  const [subCategoryId, setSubCategoryId] = useState('');
  const [description, setDescription] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (transaction && isOpen) {
        setCategoryId(transaction.categoryId || '');
        setSubCategoryId(transaction.subCategoryId || '');
        setDescription(transaction.description || '');
    }
  }, [transaction, isOpen]);

  if (!isOpen || !transaction) return null;

  const isSplit = Boolean(transaction.isSplit && transaction.splits?.length);
  const canSplit = transaction.type !== 'TRANSFER';

  const handleSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      setLoading(true);
      try {
          // Never wipe/override category fields on a split transaction from quick edit
          const patch: Partial<Transaction> = isSplit
            ? { description }
            : {
                categoryId: categoryId || undefined,
                subCategoryId: subCategoryId || undefined,
                description
              };
          if (onSave) {
              await onSave(transaction.id, patch);
          } else {
              await transactionService.update(transaction.id, patch);
              events.emit(EVENTS.TRANSACTIONS_CHANGED);
              events.emit(EVENTS.ACCOUNTS_CHANGED);
              events.emit(EVENTS.CREDIT_CARDS_CHANGED);
          }
          onSuccess();
          onClose();
      } catch (err) {
          console.error(err);
          alert('Failed to update transaction');
      } finally {
          setLoading(false);
      }
  };

  const filteredCategories = categories.filter(c => c.type === transaction.type);
  const activeSubCategories = categoryId 
    ? categories.find(c => c.id === categoryId)?.subCategories || []
    : [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-[#1c1c1e] border border-white/10 rounded-3xl w-full max-w-sm shadow-2xl animate-in fade-in zoom-in duration-200">
        <div className="flex items-center justify-between p-5 border-b border-white/10">
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <Tag className="w-4 h-4 text-purple-400" />
            Quick Edit
          </h2>
          <button onClick={onClose} className="text-gray-400 hover:text-white transition-colors">
            <X className="h-5 w-5" />
          </button>
        </div>
        
        <form onSubmit={handleSubmit} className="p-5 space-y-4">
            {/* Description */}
            <div className="space-y-1.5">
                <label className="text-xs font-semibold text-gray-400 uppercase tracking-wider">Description</label>
                <input
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="block w-full px-3.5 py-2.5 bg-white/5 border border-white/10 rounded-2xl text-white focus:outline-none focus:ring-2 focus:ring-purple-500/40"
                    placeholder="Transaction description"
                />
            </div>

            {isSplit ? (
              <div className="p-3.5 rounded-2xl bg-purple-500/10 border border-purple-500/20 space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-purple-300">
                  <Split className="w-3.5 h-3.5" />
                  {getSplitPreviewLabel(transaction.splits, categories, 3)}
                </div>
                <p className="text-[11px] text-gray-400">
                  This transaction has {transaction.splits?.length} split items. Use full edit to adjust individual categories or amounts.
                </p>
              </div>
            ) : (
              <>
                {/* Category */}
                <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-gray-400 uppercase tracking-wider">Category</label>
                    <Select
                        value={categoryId}
                        onChange={(val) => { setCategoryId(val); setSubCategoryId(''); }}
                        options={[
                            { value: '', label: 'Uncategorized' },
                            ...filteredCategories.map(c => ({
                                value: c.id,
                                label: c.name,
                                icon: c.icon || undefined,
                            })),
                        ]}
                        className="w-full px-3.5 py-2.5 bg-white/5 border border-white/10 rounded-2xl text-white focus:outline-none focus:ring-2 focus:ring-purple-500/40"
                    />
                </div>

                {/* Sub-Category */}
                {activeSubCategories.length > 0 && (
                    <div className="space-y-1.5 animate-in slide-in-from-top-2 fade-in">
                        <label className="text-xs font-semibold text-gray-400 uppercase tracking-wider">Sub-Category</label>
                        <Select
                            value={subCategoryId}
                            onChange={(val) => setSubCategoryId(val)}
                            options={[
                                { value: '', label: 'None' },
                                ...activeSubCategories.map(s => ({
                                    value: s.id,
                                    label: s.name,
                                })),
                            ]}
                            className="w-full px-3.5 py-2.5 bg-white/5 border border-white/10 rounded-2xl text-white focus:outline-none focus:ring-2 focus:ring-purple-500/40"
                        />
                    </div>
                )}
              </>
            )}

            <div className="pt-2 flex flex-col gap-2">
                <button
                    type="submit"
                    disabled={loading}
                    className="w-full flex items-center justify-center gap-2 py-2.5 bg-gradient-to-r from-blue-500 to-purple-600 hover:opacity-95 text-white rounded-2xl font-bold transition-all shadow-lg shadow-purple-900/20 disabled:opacity-50"
                >
                    {loading ? 'Saving...' : (
                        <>
                            <Save className="w-4 h-4" />
                            Save Changes
                        </>
                    )}
                </button>
                
                {onEditFully && canSplit && (
                    <button
                        type="button"
                        onClick={() => onEditFully(transaction, { startInSplit: true })}
                        className="w-full flex items-center justify-center gap-1.5 py-2 rounded-2xl bg-purple-500/10 hover:bg-purple-500/20 border border-purple-500/25 text-xs font-semibold text-purple-300 transition-colors"
                    >
                        <Split className="w-3.5 h-3.5" />
                        {isSplit ? 'Edit Split Breakdown' : 'Split into Categories'}
                    </button>
                )}

                {onEditFully && (
                    <button
                        type="button"
                        onClick={() => onEditFully(transaction)}
                        className="w-full py-1.5 text-xs text-gray-400 hover:text-white transition-colors"
                    >
                        Edit full details (Date, Account, Tags)
                    </button>
                )}
            </div>
        </form>
      </div>
    </div>
  );
}
