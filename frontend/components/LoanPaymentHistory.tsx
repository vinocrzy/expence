'use client';

import type { LoanPayment } from '../lib/db-types';

const KIND_LABEL: Record<LoanPayment['kind'], string> = {
  EMI: 'EMI',
  PAYMENT: 'Payment',
  PREPAYMENT: 'Prepayment',
  DRAW: 'Cash drawn',
  CLOSURE: 'Closure',
};

const fmt = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 2 });

export default function LoanPaymentHistory({ payments }: { payments: LoanPayment[] }) {
  if (!payments.length) {
    return <p className="text-sm text-gray-500">No payments recorded yet.</p>;
  }
  const sorted = [...payments].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  return (
    <div className="space-y-2">
      {sorted.map(p => (
        <div key={p.id} className="flex items-center justify-between p-3 rounded-2xl bg-white/5 border border-white/5">
          <div>
            <div className="text-sm font-bold text-white">{KIND_LABEL[p.kind]}</div>
            <div className="text-xs text-gray-500">{new Date(p.date).toLocaleDateString()}</div>
          </div>
          <div className="text-right">
            <div className={`font-mono font-bold ${p.kind === 'DRAW' ? 'text-blue-400' : 'text-white'}`}>
              {p.kind === 'DRAW' ? '+' : ''}₹ {fmt(p.amount)}
            </div>
            {p.kind !== 'DRAW' && (
              <div className="text-xs text-gray-500 font-mono">
                Prin ₹{fmt(p.principalPaid)} · Int ₹{fmt(p.interestPaid)}
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
