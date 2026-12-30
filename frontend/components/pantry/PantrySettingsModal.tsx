'use client';

import { useState, useEffect } from 'react';
import { X, Settings2, Check } from 'lucide-react';
import type { Category, PantrySettings } from '@/lib/db-types';

interface PantrySettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  categories: Category[];
  settings: PantrySettings;
  onSave: (patch: Partial<PantrySettings>) => Promise<void>;
}

const LOOKBACK_OPTIONS = [14, 30, 60, 90];

export default function PantrySettingsModal({
  isOpen,
  onClose,
  categories,
  settings,
  onSave,
}: PantrySettingsModalProps) {
  const [trackedCategoryIds, setTrackedCategoryIds] = useState<string[]>([]);
  const [trackedSubCategoryIds, setTrackedSubCategoryIds] = useState<string[]>([]);
  const [lookbackDays, setLookbackDays] = useState<number>(30);
  const [saving, setSaving] = useState(false);

  const expenseCategories = categories.filter((c) => !c.type || c.type === 'EXPENSE');

  useEffect(() => {
    if (!isOpen) return;
    setTrackedCategoryIds(settings.trackedCategoryIds ?? []);
    setTrackedSubCategoryIds(settings.trackedSubCategoryIds ?? []);
    setLookbackDays(settings.lookbackDays ?? 30);
  }, [isOpen, settings]);

  if (!isOpen) return null;

  const toggleCategory = (id: string) => {
    setTrackedCategoryIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const toggleSubCategory = (id: string) => {
    setTrackedSubCategoryIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSave({
        trackedCategoryIds,
        trackedSubCategoryIds,
        lookbackDays,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <div className="w-full max-w-lg bg-[#18181b] border border-white/10 rounded-3xl shadow-2xl overflow-hidden max-h-[88vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-purple-500/15 text-purple-400 flex items-center justify-center">
              <Settings2 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white">Pantry Settings</h2>
              <p className="text-xs text-gray-400">
                Choose which categories feed your virtual pantry
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-full text-gray-400 hover:text-white hover:bg-white/10 transition-colors"
            aria-label="Close settings"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5 flex-1">
          <div>
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400">
                Tracked Expense Categories
              </h3>
              {trackedCategoryIds.length === 0 && trackedSubCategoryIds.length === 0 && (
                <span className="text-[11px] text-emerald-400 font-medium">
                  Auto-detect active
                </span>
              )}
            </div>
            <p className="text-xs text-gray-500 mb-3">
              Leave all unchecked to automatically detect grocery, vegetable, fruit, dairy, and non-veg categories by name. Select specific categories for tighter control.
            </p>

            {expenseCategories.length === 0 ? (
              <p className="text-sm text-gray-500 italic">No expense categories found yet.</p>
            ) : (
              <div className="space-y-2">
                {expenseCategories.map((cat) => {
                  const selected = trackedCategoryIds.includes(cat.id);
                  return (
                    <div
                      key={cat.id}
                      className="rounded-2xl bg-black/30 border border-white/5 p-3 space-y-2"
                    >
                      <button
                        type="button"
                        onClick={() => toggleCategory(cat.id)}
                        className="w-full flex items-center justify-between gap-2 text-left"
                      >
                        <div className="flex items-center gap-2.5">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: cat.color || '#10b981' }}
                          />
                          <span className="text-sm font-medium text-white">{cat.name}</span>
                        </div>
                        <span
                          className={`w-5 h-5 rounded-md border flex items-center justify-center transition-colors ${
                            selected
                              ? 'bg-emerald-500 border-emerald-500 text-black'
                              : 'border-white/20 bg-transparent'
                          }`}
                        >
                          {selected && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                        </span>
                      </button>

                      {cat.subCategories && cat.subCategories.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pl-5">
                          {cat.subCategories.map((sub) => {
                            const subSelected = trackedSubCategoryIds.includes(sub.id);
                            return (
                              <button
                                key={sub.id}
                                type="button"
                                onClick={() => toggleSubCategory(sub.id)}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-all ${
                                  subSelected
                                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                                    : 'bg-white/5 text-gray-400 border-white/5 hover:text-white'
                                }`}
                              >
                                {sub.name}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-2">
              Transaction Scan Window
            </h3>
            <p className="text-xs text-gray-500 mb-3">
              How far back to look when scanning for unreviewed grocery transactions.
            </p>
            <div className="grid grid-cols-4 gap-2">
              {LOOKBACK_OPTIONS.map((days) => (
                <button
                  key={days}
                  type="button"
                  onClick={() => setLookbackDays(days)}
                  className={`py-2 rounded-xl text-xs font-semibold border transition-all ${
                    lookbackDays === days
                      ? 'bg-purple-500/20 text-purple-300 border-purple-500/40'
                      : 'bg-white/5 text-gray-400 border-white/5 hover:text-white'
                  }`}
                >
                  Last {days}d
                </button>
              ))}
            </div>
          </div>
        </div>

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
            disabled={saving}
            className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold transition-all disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Preferences'}
          </button>
        </div>
      </div>
    </div>
  );
}
