'use client';

import { motion, AnimatePresence } from 'framer-motion';
import { CheckCircle2, AlertTriangle, Loader2 } from 'lucide-react';
import { formatINR } from '@/lib/daily-tally';

interface ConfirmSaveSheetProps {
  open: boolean;
  saving: boolean;
  draftCount: number;
  splitItemCount?: number;
  accountCount: number;
  totalSpent: number;
  unexplained: number;
  onCancel: () => void;
  onConfirm: () => void;
}

export default function ConfirmSaveSheet({
  open,
  saving,
  draftCount,
  splitItemCount = 0,
  accountCount,
  totalSpent,
  unexplained,
  onCancel,
  onConfirm,
}: ConfirmSaveSheetProps) {
  const tallied = unexplained === 0;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[60] flex items-end md:items-center justify-center bg-black/60 backdrop-blur-sm"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={() => !saving && onCancel()}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="tally-confirm-title"
            className="w-full md:max-w-md bg-[#1c1c1e] border border-white/10 rounded-t-3xl md:rounded-3xl p-6 pb-10 md:pb-6"
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 300, damping: 30 }}
            onClick={e => e.stopPropagation()}
          >
            <div className="flex flex-col items-center text-center">
              <motion.div
                initial={{ scale: 0.6 }}
                animate={{ scale: [0.6, 1.15, 1] }}
                transition={{ duration: 0.5 }}
                className={tallied ? 'text-green-400' : 'text-amber-400'}
              >
                {tallied ? <CheckCircle2 className="w-14 h-14" /> : <AlertTriangle className="w-14 h-14" />}
              </motion.div>
              <h2 id="tally-confirm-title" className="text-xl font-bold mt-3">
                {tallied ? 'All tallied!' : 'Tally not complete'}
              </h2>
              <p className="text-gray-400 text-sm mt-1">
                Save <span className="font-mono text-white">{draftCount}</span> transaction{draftCount === 1 ? '' : 's'}
                {splitItemCount > 0 && (
                  <>
                    {' '}(<span className="font-mono text-purple-300">{splitItemCount}</span> split items)
                  </>
                )}{' '}
                across <span className="font-mono text-white">{accountCount}</span> account{accountCount === 1 ? '' : 's'}?
              </p>
              <p className="text-sm text-gray-400 mt-1">
                Expenses: <span className="font-mono text-red-400">{formatINR(totalSpent)}</span>
              </p>
              {!tallied && (
                <p className="text-xs text-amber-400 mt-3 bg-amber-500/10 rounded-2xl px-3 py-2">
                  <span className="font-mono">{formatINR(unexplained)}</span> is still unexplained and will not be recorded.
                </p>
              )}
            </div>

            <div className="flex gap-3 mt-6">
              <button
                type="button"
                onClick={onCancel}
                disabled={saving}
                className="flex-1 py-3 rounded-2xl bg-white/5 border border-white/10 font-medium disabled:opacity-50"
              >
                Review
              </button>
              <button
                type="button"
                onClick={onConfirm}
                disabled={saving}
                className="flex-1 py-3 rounded-2xl bg-gradient-to-r from-blue-500 to-purple-600 font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                {saving ? 'Saving…' : 'OK, save'}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
