'use client';

import { useState } from 'react';
import Navbar from '../../../components/Navbar';
import NativeHeader from '../../../components/dashboard/NativeHeader';
import CategoryModal from '../../../components/CategoryModal';
import { useCategories } from '../../../hooks/useLocalData';
import { Category } from '../../../lib/db-types';
import { Plus, Tag, EyeOff, CheckCircle, ChevronRight, Ban } from 'lucide-react';
import clsx from 'clsx';

export default function CategoriesSettingsPage() {
  const { categories, loading, addCategory, updateCategory, refresh } =
    useCategories();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [filter, setFilter] = useState<
    'ALL' | 'EXPENSE' | 'INCOME' | 'INVESTMENT' | 'DEBT'
  >('ALL');

  const handleCreate = () => {
    setEditingCategory(null);
    setIsModalOpen(true);
  };

  const handleEdit = (category: Category) => {
    setEditingCategory(category);
    setIsModalOpen(true);
  };

  const handleSubmit = async (data: any) => {
    try {
      if (editingCategory) await updateCategory(editingCategory.id, data);
      else await addCategory(data);
    } catch (error) {
      console.error(error);
    }
  };

  const toggleStatus = async (e: React.MouseEvent, category: Category) => {
    e.stopPropagation();
    try {
      await updateCategory(category.id, { isActive: !category.isActive });
    } catch (error) {
      console.error('Failed to toggle status', error);
      refresh();
    }
  };

  const toggleUnaccountable = async (
    e: React.MouseEvent,
    category: Category
  ) => {
    e.stopPropagation();
    try {
      await updateCategory(category.id, {
        isUnaccountable: !category.isUnaccountable,
      });
    } catch (error) {
      console.error('Failed to toggle unaccountable status', error);
      refresh();
    }
  };

  const filteredCategories = categories.filter(
    (c) => filter === 'ALL' || c.type === filter
  );

  const sections = [
    { key: 'EXPENSE', label: 'Expenses', items: filteredCategories.filter((c) => c.type === 'EXPENSE') },
    { key: 'INCOME', label: 'Income', items: filteredCategories.filter((c) => c.type === 'INCOME') },
    { key: 'INVESTMENT', label: 'Investments', items: filteredCategories.filter((c) => c.type === 'INVESTMENT') },
    { key: 'DEBT', label: 'Debt / Loans', items: filteredCategories.filter((c) => c.type === 'DEBT') },
  ].filter((s) => (filter === 'ALL' || filter === s.key) && s.items.length > 0);

  return (
    <div className="min-h-screen bg-black text-white font-sans pb-32 md:pb-12 relative overflow-x-clip">
      <div className="pointer-events-none fixed inset-x-0 top-0 h-72 bg-gradient-to-b from-purple-600/[0.06] via-blue-600/[0.03] to-transparent" />
      <Navbar />

      <main className="max-w-3xl mx-auto px-4 sm:px-6 pt-0 md:pt-6 space-y-6 relative z-10">
        <NativeHeader title="Categories" backUrl="/settings" />

        <div className="hidden md:flex items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold text-white tracking-tight">Categories</h1>
            <p className="text-sm text-gray-400 mt-1">
              Organize tags, sub-categories, visibility, and unaccountable flags.
            </p>
          </div>
          <button
            onClick={handleCreate}
            className="flex items-center gap-1.5 px-4 py-2.5 rounded-2xl bg-gradient-to-r from-blue-500 to-purple-600 text-white text-xs font-bold shadow-lg shadow-purple-900/25 hover:opacity-95 transition-all"
          >
            <Plus className="w-4 h-4" /> New Category
          </button>
        </div>

        {/* Filter Bar */}
        <div className="flex items-center justify-between gap-2.5">
          <div className="bg-[#1c1c1e]/80 backdrop-blur-xl rounded-2xl p-1 flex items-center border border-white/5 overflow-x-auto scrollbar-hide">
            {(['ALL', 'EXPENSE', 'INCOME', 'INVESTMENT', 'DEBT'] as const).map(
              (f) => (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  className={clsx(
                    'px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all whitespace-nowrap',
                    filter === f
                      ? 'bg-gradient-to-r from-blue-500 to-purple-600 text-white shadow-sm'
                      : 'text-gray-400 hover:text-white'
                  )}
                >
                  {f === 'ALL' ? 'All' : f.charAt(0) + f.slice(1).toLowerCase()}
                </button>
              )
            )}
          </div>

          <button
            onClick={handleCreate}
            className="md:hidden w-9 h-9 flex items-center justify-center rounded-2xl bg-gradient-to-r from-blue-500 to-purple-600 text-white shadow-lg shrink-0"
            aria-label="Add category"
          >
            <Plus className="w-5 h-5" />
          </button>
        </div>

        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3, 4, 5].map((i) => (
              <div
                key={i}
                className="h-16 bg-[#1c1c1e]/80 rounded-2xl border border-white/5 animate-pulse"
              />
            ))}
          </div>
        ) : sections.length > 0 ? (
          <div className="space-y-6">
            {sections.map((section) => (
              <section key={section.key}>
                <h3 className="text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-2 px-2">
                  {section.label} ({section.items.length})
                </h3>
                <div className="bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl border border-white/5 overflow-hidden divide-y divide-white/5 shadow-xl">
                  {section.items.map((cat) => (
                    <CategoryRow
                      key={cat.id}
                      category={cat}
                      onEdit={() => handleEdit(cat)}
                      onToggle={(e) => toggleStatus(e, cat)}
                      onToggleUnaccountable={(e) => toggleUnaccountable(e, cat)}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        ) : (
          <div className="text-center py-14 text-gray-400 bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl border border-white/5 space-y-3">
            <Tag className="w-8 h-8 text-gray-500 mx-auto" />
            <p className="text-sm">No categories found.</p>
            <button
              onClick={handleCreate}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-blue-500 to-purple-600 text-white text-xs font-bold"
            >
              Create Category
            </button>
          </div>
        )}
      </main>

      <CategoryModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSubmit={handleSubmit}
        initialData={editingCategory}
      />
    </div>
  );
}

function CategoryRow({
  category,
  onEdit,
  onToggle,
  onToggleUnaccountable,
}: {
  category: Category;
  onEdit: () => void;
  onToggle: (e: React.MouseEvent) => void;
  onToggleUnaccountable: (e: React.MouseEvent) => void;
}) {
  return (
    <div
      onClick={onEdit}
      className="flex items-center justify-between p-4 cursor-pointer hover:bg-white/[0.04] transition-colors group"
    >
      <div className="flex items-center gap-3.5 min-w-0">
        <div
          className="w-10 h-10 rounded-2xl flex items-center justify-center text-white shadow-inner relative shrink-0"
          style={{
            backgroundColor: category.isActive ? category.color : '#27272a',
          }}
        >
          <Tag className="h-4 w-4" />
          {!category.isActive && (
            <div className="absolute inset-0 bg-black/60 rounded-2xl flex items-center justify-center">
              <EyeOff className="w-4 h-4 text-gray-400" />
            </div>
          )}
        </div>
        <div className="min-w-0 flex items-center gap-2 flex-wrap">
          <span
            className={clsx(
              'font-semibold text-sm transition-colors',
              category.isActive ? 'text-white' : 'text-gray-500 line-through'
            )}
          >
            {category.name}
          </span>
          {category.isUnaccountable && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide bg-amber-500/15 text-amber-300 border border-amber-500/25">
              <Ban className="w-2.5 h-2.5" />
              Unaccountable
            </span>
          )}
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onToggleUnaccountable}
          title={
            category.isUnaccountable
              ? 'Include in analytics & calculations'
              : 'Exclude from analytics & calculations'
          }
          className={clsx(
            'w-8 h-8 rounded-xl flex items-center justify-center transition-all',
            category.isUnaccountable
              ? 'bg-amber-500/20 text-amber-300 hover:bg-amber-500/30'
              : 'bg-white/5 text-gray-400 hover:bg-amber-500/20 hover:text-amber-300'
          )}
        >
          <Ban className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onToggle}
          title={category.isActive ? 'Hide category' : 'Show category'}
          className={clsx(
            'w-8 h-8 rounded-xl flex items-center justify-center transition-all',
            category.isActive
              ? 'bg-white/5 text-gray-400 hover:bg-red-500/20 hover:text-red-400'
              : 'bg-emerald-500/20 text-emerald-400'
          )}
        >
          {category.isActive ? (
            <EyeOff className="w-4 h-4" />
          ) : (
            <CheckCircle className="w-4 h-4" />
          )}
        </button>
        <ChevronRight className="w-4 h-4 text-gray-600 group-hover:text-gray-300" />
      </div>
    </div>
  );
}
