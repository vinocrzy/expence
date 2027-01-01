'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Calendar,
  RefreshCw,
  Tag,
  CreditCard,
  Bell,
  Users,
  Sparkles,
  Link2,
  Trash2,
  PauseCircle,
  PlayCircle,
  Ban,
} from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import clsx from 'clsx';
import type {
  Category,
  RecurringFrequency,
  RecurringKind,
  RecurringStatus,
  RecurringTransaction,
} from '@/lib/db-types';
import type { PaymentAccountOption } from '@/hooks/useSubscriptions';
import {
  SUBSCRIPTION_PRESETS,
  type SubscriptionPreset,
} from '@/lib/subscription-catalog';
import {
  DEFAULT_REMINDER_BY_FREQUENCY,
  FREQUENCY_LABELS,
  KIND_LABELS,
  inferKind,
} from '@/lib/subscription-engine';
import Select from '@/components/ui/Select';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  editingItem?: RecurringTransaction;
  defaultKind?: RecurringKind;
  categories: Category[];
  paymentOptions: PaymentAccountOption[];
  onSave: (
    payload: Omit<RecurringTransaction, 'id' | 'createdAt' | 'updatedAt' | 'householdId'>,
    existingId?: string,
  ) => Promise<void>;
  onDelete?: (id: string) => Promise<unknown>;
  onPause?: (id: string) => Promise<unknown>;
  onResume?: (id: string) => Promise<unknown>;
  onCancel?: (id: string) => Promise<unknown>;
}

const toDateInput = (iso?: string) => {
  if (!iso) return new Date().toISOString().split('T')[0];
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return new Date().toISOString().split('T')[0];
  return d.toISOString().split('T')[0];
};

const kindToTxType = (kind: RecurringKind): RecurringTransaction['type'] => {
  if (kind === 'INCOME') return 'INCOME';
  if (kind === 'SIP') return 'INVESTMENT';
  if (kind === 'EMI') return 'DEBT';
  return 'EXPENSE';
};

export default function SubscriptionModal({
  isOpen,
  onClose,
  editingItem,
  defaultKind = 'SUBSCRIPTION',
  categories,
  paymentOptions,
  onSave,
  onDelete,
  onPause,
  onResume,
  onCancel,
}: Props) {
  const [kind, setKind] = useState<RecurringKind>(defaultKind);
  const [name, setName] = useState('');
  const [provider, setProvider] = useState('');
  const [planName, setPlanName] = useState('');
  const [brandColor, setBrandColor] = useState<string | undefined>(undefined);
  const [icon, setIcon] = useState<string | undefined>(undefined);
  const [amount, setAmount] = useState('');
  const [frequency, setFrequency] = useState<RecurringFrequency>('MONTHLY');
  const [customIntervalDays, setCustomIntervalDays] = useState('30');
  const [nextDueDate, setNextDueDate] = useState(toDateInput());
  const [billingAnchorDay, setBillingAnchorDay] = useState(String(new Date().getDate()));
  const [categoryId, setCategoryId] = useState('');
  const [subCategoryId, setSubCategoryId] = useState('');
  const [accountId, setAccountId] = useState('');
  const [autoPay, setAutoPay] = useState(true);
  const [isTrial, setIsTrial] = useState(false);
  const [trialEndsAt, setTrialEndsAt] = useState('');
  const [reminderDaysBefore, setReminderDaysBefore] = useState('3');
  const [sharedMembers, setSharedMembers] = useState('');
  const [myShareAmount, setMyShareAmount] = useState('');
  const [cancelUrl, setCancelUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    if (editingItem) {
      const k = inferKind(editingItem);
      setKind(k);
      setName(editingItem.name);
      setProvider(editingItem.provider || '');
      setPlanName(editingItem.planName || '');
      setBrandColor(editingItem.brandColor);
      setIcon(editingItem.icon);
      setAmount(String(editingItem.amount ?? ''));
      setFrequency(editingItem.frequency);
      setCustomIntervalDays(String(editingItem.customIntervalDays ?? 30));
      // FIX: Always preserve existing nextDueDate instead of resetting to startDate!
      setNextDueDate(toDateInput(editingItem.nextDueDate || editingItem.startDate));
      setBillingAnchorDay(
        String(
          editingItem.billingAnchorDay ??
            new Date(editingItem.nextDueDate || editingItem.startDate || Date.now()).getDate(),
        ),
      );
      setCategoryId(editingItem.categoryId || '');
      setSubCategoryId(editingItem.subCategoryId || '');
      setAccountId(editingItem.accountId || '');
      setAutoPay(Boolean(editingItem.autoPay));
      setIsTrial(editingItem.status === 'TRIAL');
      setTrialEndsAt(editingItem.trialEndsAt ? toDateInput(editingItem.trialEndsAt) : '');
      setReminderDaysBefore(
        String(
          editingItem.reminderDaysBefore ??
            DEFAULT_REMINDER_BY_FREQUENCY[editingItem.frequency] ??
            3,
        ),
      );
      setSharedMembers(editingItem.sharedMembers ? String(editingItem.sharedMembers) : '');
      setMyShareAmount(
        editingItem.myShareAmount !== undefined ? String(editingItem.myShareAmount) : '',
      );
      setCancelUrl(editingItem.cancelUrl || '');
      setNotes(editingItem.notes || '');
      setShowAdvanced(
        Boolean(editingItem.sharedMembers || editingItem.cancelUrl || editingItem.notes),
      );
    } else {
      const today = toDateInput();
      setKind(defaultKind);
      setName('');
      setProvider('');
      setPlanName('');
      setBrandColor(undefined);
      setIcon(undefined);
      setAmount('');
      setFrequency('MONTHLY');
      setCustomIntervalDays('30');
      setNextDueDate(today);
      setBillingAnchorDay(String(new Date().getDate()));
      setCategoryId('');
      setSubCategoryId('');
      setAccountId('');
      setAutoPay(defaultKind === 'SUBSCRIPTION');
      setIsTrial(false);
      setTrialEndsAt('');
      setReminderDaysBefore(String(DEFAULT_REMINDER_BY_FREQUENCY.MONTHLY));
      setSharedMembers('');
      setMyShareAmount('');
      setCancelUrl('');
      setNotes('');
      setShowAdvanced(false);
    }
  }, [editingItem, isOpen, defaultKind]);

  const txType = kindToTxType(kind);
  const filteredCategories = useMemo(
    () => categories.filter((c) => !c.type || c.type === txType),
    [categories, txType],
  );
  const activeSubCategories = useMemo(() => {
    if (!categoryId) return [];
    return categories.find((c) => c.id === categoryId)?.subCategories || [];
  }, [categories, categoryId]);

  const applyPreset = (preset: SubscriptionPreset) => {
    setKind(preset.kind);
    setName(preset.name);
    setProvider(preset.provider);
    setPlanName(preset.defaultPlan || '');
    setAmount(String(preset.suggestedAmount));
    setFrequency(preset.frequency);
    setBrandColor(preset.brandColor);
    setIcon(preset.monogram);
    setCancelUrl(preset.cancelUrl || '');
    setReminderDaysBefore(String(DEFAULT_REMINDER_BY_FREQUENCY[preset.frequency]));
    setAutoPay(preset.kind === 'SUBSCRIPTION');

    // Auto-match category by hint keyword if available
    const targetType = kindToTxType(preset.kind);
    const matchedCat = categories.find(
      (c) =>
        (!c.type || c.type === targetType) &&
        preset.categoryHint.some((hint) => c.name.toLowerCase().includes(hint)),
    );
    if (matchedCat) {
      setCategoryId(matchedCat.id);
      setSubCategoryId('');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const parsedAmount = parseFloat(amount);
    if (!name.trim()) {
      setError('Please enter a title.');
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError('Please enter a valid amount greater than 0.');
      return;
    }
    if (!nextDueDate) {
      setError('Please select the next billing date.');
      return;
    }

    const parsedDue = new Date(`${nextDueDate}T09:00:00`);
    const anchor = Math.min(31, Math.max(1, parseInt(billingAnchorDay, 10) || parsedDue.getDate()));
    const parsedReminder = Math.max(0, parseInt(reminderDaysBefore, 10) || 0);
    const parsedMembers = parseInt(sharedMembers, 10);
    const parsedMyShare = myShareAmount !== '' ? parseFloat(myShareAmount) : undefined;

    const status: RecurringStatus = isTrial
      ? 'TRIAL'
      : editingItem?.status === 'PAUSED' || editingItem?.status === 'CANCELLED'
        ? editingItem.status
        : 'ACTIVE';

    setSaving(true);
    try {
      await onSave(
        {
          name: name.trim(),
          provider: provider.trim() || name.trim(),
          planName: planName.trim() || undefined,
          brandColor,
          icon,
          kind,
          type: txType,
          amount: parsedAmount,
          frequency,
          customIntervalDays:
            frequency === 'CUSTOM'
              ? Math.max(1, parseInt(customIntervalDays, 10) || 30)
              : undefined,
          billingAnchorDay: anchor,
          startDate: editingItem?.startDate || parsedDue.toISOString(),
          nextDueDate: parsedDue.toISOString(),
          categoryId: categoryId || undefined,
          subCategoryId: subCategoryId || undefined,
          accountId: accountId || undefined,
          autoPay,
          status,
          trialEndsAt:
            isTrial && trialEndsAt ? new Date(`${trialEndsAt}T09:00:00`).toISOString() : undefined,
          reminderDaysBefore: parsedReminder,
          sharedMembers:
            Number.isFinite(parsedMembers) && parsedMembers > 1 ? parsedMembers : undefined,
          myShareAmount:
            parsedMyShare !== undefined && Number.isFinite(parsedMyShare) && parsedMyShare >= 0
              ? parsedMyShare
              : undefined,
          cancelUrl: cancelUrl.trim() || undefined,
          notes: notes.trim() || undefined,
        },
        editingItem?.id,
      );
      onClose();
    } catch (err) {
      console.error(err);
      setError('Failed to save subscription. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/75 backdrop-blur-sm">
        <motion.div
          initial={{ opacity: 0, y: 24, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 24, scale: 0.98 }}
          className="w-full max-w-2xl bg-[#1c1c1e] sm:rounded-3xl rounded-t-3xl border border-white/10 shadow-2xl max-h-[92vh] flex flex-col overflow-hidden"
        >
          {/* Header */}
          <div className="px-6 py-4 border-b border-white/5 flex justify-between items-center bg-white/[0.03] shrink-0">
            <div>
              <h2 className="text-lg font-bold text-white">
                {editingItem ? `Edit ${editingItem.name}` : 'New Subscription or Bill'}
              </h2>
              <p className="text-xs text-gray-400">
                Track renewals, early alerts & budget projections
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-full hover:bg-white/10 text-gray-400 hover:text-white transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="overflow-y-auto p-6 space-y-5">
            {/* Quick Presets (when creating) */}
            {!editingItem && (
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-gray-400">
                  <Sparkles className="w-3.5 h-3.5 text-purple-400" />
                  Popular Presets
                </div>
                <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide">
                  {SUBSCRIPTION_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyPreset(preset)}
                      className="shrink-0 flex items-center gap-2 px-3 py-1.5 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-medium text-gray-200 transition-all active:scale-95"
                    >
                      <span
                        className="w-5 h-5 rounded-lg flex items-center justify-center text-[10px] font-bold text-white"
                        style={{ backgroundColor: preset.brandColor }}
                      >
                        {preset.monogram}
                      </span>
                      <span>{preset.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Kind Selector */}
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 bg-black/30 p-1 rounded-2xl border border-white/5">
              {(Object.keys(KIND_LABELS) as RecurringKind[]).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => {
                    setKind(k);
                    setCategoryId('');
                    setSubCategoryId('');
                  }}
                  className={clsx(
                    'py-2 px-1.5 rounded-xl text-[11px] font-bold transition-all truncate',
                    kind === k
                      ? 'bg-gradient-to-r from-blue-500 to-purple-600 text-white shadow'
                      : 'text-gray-400 hover:text-white',
                  )}
                >
                  {k === 'SUBSCRIPTION'
                    ? 'Sub'
                    : k === 'UTILITY'
                      ? 'Utility'
                      : k === 'INSURANCE'
                        ? 'Insurance'
                        : k === 'EMI'
                          ? 'EMI'
                          : k === 'SIP'
                            ? 'SIP'
                            : 'Income'}
                </button>
              ))}
            </div>

            {error && (
              <div className="px-4 py-2.5 rounded-2xl bg-red-500/15 border border-red-500/30 text-red-300 text-xs font-medium">
                {error}
              </div>
            )}

            {/* Title & Plan */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-1.5">
                  Service / Title *
                </label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Netflix, Amazon Prime"
                  className="w-full bg-black/30 border border-white/10 rounded-2xl px-4 py-2.5 text-sm text-white placeholder-gray-600 focus:outline-none focus:border-blue-500"
                  required
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-1.5">
                  Plan Name (Optional)
                </label>
                <input
                  value={planName}
                  onChange={(e) => setPlanName(e.target.value)}
                  placeholder="e.g. Standard 1080p, Annual"
                  className="w-full bg-black/30 border border-white/10 rounded-2xl px-4 py-2.5 text-sm text-white placeholder-gray-600 focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            {/* Amount & Frequency */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-1.5">
                  Amount (₹) *
                </label>
                <div className="relative">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 font-bold text-sm">
                    ₹
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="499"
                    className="w-full bg-black/30 border border-white/10 rounded-2xl pl-9 pr-4 py-2.5 text-sm font-mono text-white placeholder-gray-600 focus:outline-none focus:border-blue-500"
                    required
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-1.5">
                  Billing Cycle
                </label>
                <div className="relative">
                  <RefreshCw className="w-4 h-4 text-gray-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
                  <Select
                    value={frequency}
                    onChange={(val) => {
                      const freq = val as RecurringFrequency;
                      setFrequency(freq);
                      if (!editingItem) {
                        setReminderDaysBefore(String(DEFAULT_REMINDER_BY_FREQUENCY[freq]));
                      }
                    }}
                    searchable={false}
                    options={(Object.keys(FREQUENCY_LABELS) as RecurringFrequency[]).map((f) => ({
                      value: f,
                      label: FREQUENCY_LABELS[f],
                    }))}
                    className="w-full bg-black/30 border border-white/10 rounded-2xl pl-10 pr-4 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>
            </div>

            {/* Custom interval + Next Renewal + Anchor day */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div className={frequency === 'CUSTOM' ? 'sm:col-span-1' : 'sm:col-span-2'}>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-1.5">
                  Next Renewal Date *
                </label>
                <div className="relative">
                  <Calendar className="w-4 h-4 text-gray-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="date"
                    value={nextDueDate}
                    onChange={(e) => {
                      setNextDueDate(e.target.value);
                      if (!editingItem && e.target.value) {
                        setBillingAnchorDay(String(new Date(e.target.value).getDate()));
                      }
                    }}
                    className="w-full bg-black/30 border border-white/10 rounded-2xl pl-10 pr-3 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500"
                    required
                  />
                </div>
              </div>
              {frequency === 'CUSTOM' && (
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-1.5">
                    Every (Days)
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={customIntervalDays}
                    onChange={(e) => setCustomIntervalDays(e.target.value)}
                    className="w-full bg-black/30 border border-white/10 rounded-2xl px-4 py-2.5 text-sm font-mono text-white focus:outline-none focus:border-blue-500"
                  />
                </div>
              )}
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-1.5">
                  Billing Day (1–31)
                </label>
                <input
                  type="number"
                  min="1"
                  max="31"
                  value={billingAnchorDay}
                  onChange={(e) => setBillingAnchorDay(e.target.value)}
                  className="w-full bg-black/30 border border-white/10 rounded-2xl px-4 py-2.5 text-sm font-mono text-white focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            {/* Category & Payment Account/Card */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-1.5">
                  Category
                </label>
                <div className="relative">
                  <Tag className="w-4 h-4 text-gray-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
                  <Select
                    value={categoryId}
                    onChange={(val) => {
                      setCategoryId(val);
                      setSubCategoryId('');
                    }}
                    placeholder="Select Category"
                    options={[
                      { value: '', label: 'Select Category (Optional)' },
                      ...filteredCategories.map((c) => ({
                        value: c.id,
                        label: c.name,
                        icon: c.icon || undefined,
                      })),
                    ]}
                    className="w-full bg-black/30 border border-white/10 rounded-2xl pl-10 pr-4 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500"
                  />
                </div>
                {activeSubCategories.length > 0 && (
                  <Select
                    value={subCategoryId}
                    onChange={(val) => setSubCategoryId(val)}
                    placeholder="Sub-category (optional)"
                    options={[
                      { value: '', label: 'Sub-category (optional)' },
                      ...activeSubCategories.map((s) => ({ value: s.id, label: s.name })),
                    ]}
                    className="w-full mt-2 bg-black/30 border border-white/10 rounded-2xl px-4 py-2.5 text-sm text-white"
                  />
                )}
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-1.5">
                  {kind === 'INCOME' ? 'Credit To Account' : 'Pay From (Bank / Card)'}
                </label>
                <div className="relative">
                  <CreditCard className="w-4 h-4 text-gray-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
                  <Select
                    value={accountId}
                    onChange={(val) => setAccountId(val)}
                    placeholder="Select Account / Card"
                    options={[
                      { value: '', label: 'Unassigned (Optional)' },
                      ...paymentOptions.map((a) => ({
                        value: a.id,
                        label: `${a.name}${a.isCard ? ' · Card' : ''}`,
                      })),
                    ]}
                    className="w-full bg-black/30 border border-white/10 rounded-2xl pl-10 pr-4 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>
            </div>

            {/* Alerts & Trial Controls */}
            <div className="p-4 rounded-2xl bg-black/25 border border-white/5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs font-bold text-gray-200">
                  <Bell className="w-4 h-4 text-amber-400" />
                  Early Renewal Alert
                </div>
                <div className="flex items-center gap-2 text-xs text-gray-300">
                  <span>Remind me</span>
                  <input
                    type="number"
                    min="0"
                    max="60"
                    value={reminderDaysBefore}
                    onChange={(e) => setReminderDaysBefore(e.target.value)}
                    className="w-16 bg-white/5 border border-white/10 rounded-xl px-2.5 py-1 text-center font-mono text-white"
                  />
                  <span>days before</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4 pt-1 border-t border-white/5">
                <label className="flex items-center gap-2 text-xs text-gray-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoPay}
                    onChange={(e) => setAutoPay(e.target.checked)}
                    className="rounded border-white/20 bg-white/5 text-blue-500"
                  />
                  Auto-pay enabled
                </label>

                <label className="flex items-center gap-2 text-xs text-gray-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isTrial}
                    onChange={(e) => setIsTrial(e.target.checked)}
                    className="rounded border-white/20 bg-white/5 text-amber-500"
                  />
                  Currently on Free Trial
                </label>
              </div>

              {isTrial && (
                <div className="pt-1">
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-amber-300 mb-1">
                    Trial Ends On
                  </label>
                  <input
                    type="date"
                    value={trialEndsAt}
                    onChange={(e) => setTrialEndsAt(e.target.value)}
                    className="w-full sm:w-56 bg-white/5 border border-amber-500/30 rounded-xl px-3 py-2 text-xs text-white"
                  />
                </div>
              )}
            </div>

            {/* Optional Advanced Section */}
            <div>
              <button
                type="button"
                onClick={() => setShowAdvanced((v) => !v)}
                className="text-xs font-semibold text-blue-400 hover:text-blue-300 flex items-center gap-1"
              >
                {showAdvanced ? 'Hide' : 'Show'} shared split, cancel link & notes
              </button>

              {showAdvanced && (
                <div className="mt-3 p-4 rounded-2xl bg-black/25 border border-white/5 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-1">
                        <Users className="w-3.5 h-3.5" />
                        Shared Members
                      </label>
                      <input
                        type="number"
                        min="1"
                        value={sharedMembers}
                        onChange={(e) => {
                          setSharedMembers(e.target.value);
                          const m = parseInt(e.target.value, 10);
                          const a = parseFloat(amount);
                          if (m > 1 && a > 0 && !myShareAmount) {
                            setMyShareAmount(String(Math.round(a / m)));
                          }
                        }}
                        placeholder="e.g. 4 (Family Plan)"
                        className="w-full bg-black/30 border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-1">
                        My Share (₹)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={myShareAmount}
                        onChange={(e) => setMyShareAmount(e.target.value)}
                        placeholder="Leave blank if paying full"
                        className="w-full bg-black/30 border border-white/10 rounded-xl px-3 py-2 text-xs font-mono text-white"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-1">
                      <Link2 className="w-3.5 h-3.5" />
                      Manage / Cancel URL
                    </label>
                    <input
                      type="url"
                      value={cancelUrl}
                      onChange={(e) => setCancelUrl(e.target.value)}
                      placeholder="https://..."
                      className="w-full bg-black/30 border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-1">
                      Notes
                    </label>
                    <textarea
                      rows={2}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Account email, renewal instructions, family split info..."
                      className="w-full bg-black/30 border border-white/10 rounded-xl px-3 py-2 text-xs text-white resize-none"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Footer Actions */}
            <div className="pt-2 space-y-3">
              <button
                type="submit"
                disabled={saving}
                className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-blue-500 to-purple-600 text-white text-sm font-bold shadow-lg shadow-purple-900/30 hover:opacity-95 transition-all active:scale-[0.99] disabled:opacity-50"
              >
                {saving
                  ? 'Saving...'
                  : editingItem
                    ? 'Save Changes'
                    : `Create ${KIND_LABELS[kind]}`}
              </button>

              {editingItem && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/5">
                  <div className="flex items-center gap-2">
                    {editingItem.status === 'PAUSED' || editingItem.status === 'CANCELLED' ? (
                      onResume && (
                        <button
                          type="button"
                          onClick={async () => {
                            await onResume(editingItem.id);
                            onClose();
                          }}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/15 text-emerald-300 border border-emerald-500/20 text-xs font-semibold hover:bg-emerald-500/25"
                        >
                          <PlayCircle className="w-3.5 h-3.5" /> Resume
                        </button>
                      )
                    ) : (
                      <>
                        {onPause && (
                          <button
                            type="button"
                            onClick={async () => {
                              await onPause(editingItem.id);
                              onClose();
                            }}
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/15 text-amber-300 border border-amber-500/20 text-xs font-semibold hover:bg-amber-500/25"
                          >
                            <PauseCircle className="w-3.5 h-3.5" /> Pause
                          </button>
                        )}
                        {onCancel && (
                          <button
                            type="button"
                            onClick={async () => {
                              await onCancel(editingItem.id);
                              onClose();
                            }}
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 text-gray-300 border border-white/10 text-xs font-semibold hover:bg-white/10"
                          >
                            <Ban className="w-3.5 h-3.5" /> Mark Cancelled
                          </button>
                        )}
                      </>
                    )}
                  </div>

                  {onDelete && (
                    <button
                      type="button"
                      onClick={async () => {
                        if (confirm(`Delete "${editingItem.name}" permanently?`)) {
                          await onDelete(editingItem.id);
                          onClose();
                        }
                      }}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-red-500/15 text-red-400 border border-red-500/20 text-xs font-semibold hover:bg-red-500/25"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Delete
                    </button>
                  )}
                </div>
              )}
            </div>
          </form>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
