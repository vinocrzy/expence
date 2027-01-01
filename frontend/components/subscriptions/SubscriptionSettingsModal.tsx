'use client';

import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Bell, ShieldCheck, X } from 'lucide-react';
import type { SubscriptionSettings } from '@/lib/db-types';

interface Props {
  isOpen: boolean;
  settings?: SubscriptionSettings;
  onClose: () => void;
  onSave: (patch: Partial<SubscriptionSettings>) => Promise<SubscriptionSettings>;
}

export default function SubscriptionSettingsModal({
  isOpen,
  settings,
  onClose,
  onSave,
}: Props) {
  const [monthlyCap, setMonthlyCap] = useState('');
  const [defaultReminderDays, setDefaultReminderDays] = useState('5');
  const [browserNotifications, setBrowserNotifications] = useState(false);
  const [permissionState, setPermissionState] = useState<string>('default');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setMonthlyCap(settings?.monthlyCap ? String(settings.monthlyCap) : '');
    setDefaultReminderDays(String(settings?.defaultReminderDays ?? 5));
    setBrowserNotifications(Boolean(settings?.browserNotifications));
    if (typeof window !== 'undefined' && 'Notification' in window) {
      setPermissionState(Notification.permission);
    } else {
      setPermissionState('unsupported');
    }
  }, [isOpen, settings]);

  if (!isOpen) return null;

  const handleToggleBrowser = async (checked: boolean) => {
    if (!checked) {
      setBrowserNotifications(false);
      return;
    }
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setPermissionState('unsupported');
      return;
    }
    if (Notification.permission === 'granted') {
      setPermissionState('granted');
      setBrowserNotifications(true);
      return;
    }
    if (Notification.permission === 'denied') {
      setPermissionState('denied');
      setBrowserNotifications(false);
      return;
    }
    try {
      const result = await Notification.requestPermission();
      setPermissionState(result);
      setBrowserNotifications(result === 'granted');
    } catch {
      setBrowserNotifications(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const cap = parseFloat(monthlyCap);
      await onSave({
        monthlyCap: Number.isFinite(cap) && cap > 0 ? cap : undefined,
        defaultReminderDays: Math.max(0, Math.min(60, parseInt(defaultReminderDays, 10) || 5)),
        browserNotifications,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        className="w-full max-w-md bg-[#1c1c1e] rounded-3xl p-6 border border-white/10 shadow-2xl space-y-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold text-white">Subscription Preferences</h3>
            <p className="text-xs text-gray-400 mt-0.5">
              Set your monthly spend cap & early alert behavior
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-white/10 text-gray-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-4">
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-1.5">
              Dedicated Monthly Subscription Cap (₹)
            </label>
            <input
              type="number"
              min="0"
              value={monthlyCap}
              onChange={(e) => setMonthlyCap(e.target.value)}
              placeholder="e.g. 2500 (optional)"
              className="w-full bg-black/30 border border-white/10 rounded-2xl px-4 py-2.5 text-sm font-mono text-white placeholder-gray-600 focus:outline-none focus:border-blue-500"
            />
            <p className="text-[11px] text-gray-500 mt-1">
              Works alongside your active Smart Budget to highlight headroom and overspend.
            </p>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-1.5">
              Default Early Alert Lead Time (Days)
            </label>
            <input
              type="number"
              min="0"
              max="60"
              value={defaultReminderDays}
              onChange={(e) => setDefaultReminderDays(e.target.value)}
              className="w-full bg-black/30 border border-white/10 rounded-2xl px-4 py-2.5 text-sm font-mono text-white focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="p-4 rounded-2xl bg-black/25 border border-white/5 space-y-2">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={browserNotifications}
                onChange={(e) => void handleToggleBrowser(e.target.checked)}
                disabled={permissionState === 'unsupported'}
                className="mt-0.5 rounded border-white/20 bg-white/5 text-blue-500"
              />
              <div>
                <div className="text-xs font-bold text-white flex items-center gap-1.5">
                  <Bell className="w-3.5 h-3.5 text-amber-400" />
                  Daily Browser Alert Digest
                </div>
                <p className="text-[11px] text-gray-400 mt-0.5">
                  Opt-in local browser notification (once per day when you open the app) if any renewal or trial is due soon.
                </p>
              </div>
            </label>

            {permissionState === 'denied' && (
              <p className="text-[11px] text-red-400 pl-6">
                Browser notifications are blocked in site settings. In-app alerts remain active.
              </p>
            )}
            {permissionState === 'unsupported' && (
              <p className="text-[11px] text-gray-500 pl-6">
                This browser does not support Notifications. In-app alerts remain active.
              </p>
            )}
            {permissionState === 'granted' && browserNotifications && (
              <p className="text-[11px] text-emerald-400 pl-6 flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5" /> Enabled for this device
              </p>
            )}
          </div>
        </div>

        <div className="flex gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-3 rounded-2xl bg-white/5 hover:bg-white/10 text-white text-sm font-semibold border border-white/10"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="flex-1 py-3 rounded-2xl bg-gradient-to-r from-blue-500 to-purple-600 text-white text-sm font-bold shadow-lg disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Preferences'}
          </button>
        </div>
      </motion.div>
    </div>
  );
}
