'use client';

import { Clock, Check, AlertTriangle, XCircle } from 'lucide-react';
import { PANTRY_CATEGORY_META } from '@/lib/pantry-parser';
import type { CheckInCandidate } from '@/lib/pantry-insights';
import type { PantryStatus } from '@/lib/db-types';

interface FreshnessCheckInBannerProps {
  candidates: CheckInCandidate[];
  onStillHave: (itemId: string) => Promise<unknown>;
  onUpdateStatus: (itemId: string, status: PantryStatus) => Promise<unknown>;
}

export default function FreshnessCheckInBanner({
  candidates,
  onStillHave,
  onUpdateStatus,
}: FreshnessCheckInBannerProps) {
  if (candidates.length === 0) return null;

  return (
    <section className="space-y-2.5">
      <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sky-400">
        <Clock className="w-3.5 h-3.5" />
        <span>Quick Freshness Check-In ({candidates.length})</span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
        {candidates.slice(0, 3).map((c) => {
          const meta = PANTRY_CATEGORY_META[c.item.pantryCategory];
          return (
            <div
              key={c.item.id}
              className={`rounded-2xl border p-3.5 flex flex-col gap-2.5 ${
                c.state === 'LIKELY_OUT'
                  ? 'bg-rose-500/10 border-rose-500/25'
                  : 'bg-sky-500/10 border-sky-500/20'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white truncate">
                    {c.item.canonicalName}
                  </p>
                  <p className="text-[11px] text-gray-300 mt-0.5">
                    Bought {c.daysSince}d ago · typical {c.expectedDays}d
                  </p>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border shrink-0 ${meta.badgeClass}`}
                >
                  {meta.shortLabel}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => onStillHave(c.item.id)}
                  className="inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/30 text-emerald-200 text-[11px] font-semibold transition-colors"
                >
                  <Check className="w-3 h-3" /> Have it
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateStatus(c.item.id, 'LOW')}
                  className="inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/30 text-amber-200 text-[11px] font-semibold transition-colors"
                >
                  <AlertTriangle className="w-3 h-3" /> Low
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateStatus(c.item.id, 'OUT')}
                  className="inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/30 text-rose-200 text-[11px] font-semibold transition-colors"
                >
                  <XCircle className="w-3 h-3" /> Out
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
