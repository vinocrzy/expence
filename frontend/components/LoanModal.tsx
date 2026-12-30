'use client';

import { useState, useEffect, useMemo } from 'react';
import { X, Calculator, Plus, Trash2, Coins, AlertTriangle } from 'lucide-react';
import { v4 as uuidv4 } from 'uuid';
import GoldRateField from './GoldRateField';
import Select from './ui/Select';
import type { GoldItem, LoanRepaymentMode } from '../lib/db-types';
import {
  calculateGoldValue,
  calculateLtvPercent,
  getLtvCapPercent,
  maxEligibleLoan,
  projectLoanCost,
} from '../lib/loan-math';

interface LoanModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (data: any) => Promise<void>;
  accounts: any[];
}

const KARATS = [24, 22, 21, 20, 18];

const MODES: { value: LoanRepaymentMode; label: string; hint: string }[] = [
  { value: 'BULLET', label: 'Bullet', hint: 'Principal + interest paid together at maturity' },
  { value: 'YEARLY_INTEREST', label: 'Yearly Interest', hint: 'Interest paid every year, principal at maturity' },
  { value: 'EMI', label: 'EMI', hint: 'Fixed monthly instalments (reducing balance)' },
  { value: 'OVERDRAFT', label: 'Overdraft / Flexi', hint: 'Limit against gold; interest only on the amount drawn' },
];

const emptyItem = (): GoldItem => ({ id: uuidv4(), description: '', netWeightGrams: 0, karat: 22 });

const inputCls = 'w-full bg-white/5 border border-white/10 rounded-2xl px-4 py-2 text-white';
const labelCls = 'text-sm font-medium text-gray-300';
const fmt = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 2 });

export default function LoanModal({ isOpen, onClose, onSubmit, accounts }: LoanModalProps) {
  const [name, setName] = useState('');
  const [lender, setLender] = useState('');
  const [type, setType] = useState('PERSONAL');
  const [principal, setPrincipal] = useState('');
  const [rate, setRate] = useState('');
  const [tenure, setTenure] = useState('');
  const [startDate, setStartDate] = useState(new Date().toISOString().split('T')[0]);
  const [initialPaidEmis, setInitialPaidEmis] = useState('0');
  const [linkedAccountId, setLinkedAccountId] = useState('');

  // Gold loan state
  const [repaymentMode, setRepaymentMode] = useState<LoanRepaymentMode>('EMI');
  const [items, setItems] = useState<GoldItem[]>([emptyItem()]);
  const [goldRate, setGoldRate] = useState('');
  const [ltvCap, setLtvCap] = useState('');
  const [ltvCapTouched, setLtvCapTouched] = useState(false);
  const [overdraftLimit, setOverdraftLimit] = useState('');
  const [processingFee, setProcessingFee] = useState('');
  const [gst, setGst] = useState('');
  const [otherCharges, setOtherCharges] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const isGold = type === 'GOLD';

  useEffect(() => {
    if (isOpen) {
      setName('');
      setLender('');
      setType('PERSONAL');
      setPrincipal('');
      setRate('');
      setTenure('');
      setStartDate(new Date().toISOString().split('T')[0]);
      setInitialPaidEmis('0');
      setError('');
      setLinkedAccountId(accounts.length > 0 ? accounts[0].id : '');
      setRepaymentMode('EMI');
      setItems([emptyItem()]);
      setGoldRate('');
      setLtvCap('');
      setLtvCapTouched(false);
      setOverdraftLimit('');
      setProcessingFee('');
      setGst('');
      setOtherCharges('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // Gold loans default to a bullet loan; other loan types are always EMI
  useEffect(() => {
    if (isGold) {
      setRepaymentMode(prev => (prev === 'EMI' ? 'BULLET' : prev));
      setTenure(prev => prev || '12');
    } else {
      setRepaymentMode('EMI');
    }
  }, [isGold]);

  useEffect(() => {
    if (!isGold && startDate) {
      const start = new Date(startDate);
      const now = new Date();
      const diffMonths = (now.getFullYear() - start.getFullYear()) * 12 + (now.getMonth() - start.getMonth());
      setInitialPaidEmis(diffMonths > 0 ? diffMonths.toString() : '0');
    } else {
      setInitialPaidEmis('0');
    }
  }, [startDate, isGold]);

  const principalNum = parseFloat(principal) || 0;
  const rateNum = parseFloat(rate);
  const tenureNum = parseFloat(tenure) || 0;
  const goldRateNum = parseFloat(goldRate) || 0;
  const goldValue = useMemo(() => calculateGoldValue(items, goldRateNum), [items, goldRateNum]);
  const eligible = useMemo(() => maxEligibleLoan(goldValue), [goldValue]);
  const slabCap = getLtvCapPercent(principalNum);
  const ltvCapNum = ltvCapTouched ? parseFloat(ltvCap) || 0 : slabCap;
  const ltvNow = calculateLtvPercent(principalNum, goldValue);

  const fees = useMemo(
    () => ({
      processingFee: parseFloat(processingFee) || 0,
      gst: parseFloat(gst) || 0,
      otherCharges: parseFloat(otherCharges) || 0,
    }),
    [processingFee, gst, otherCharges]
  );

  const projection = useMemo(
    () =>
      Number.isFinite(rateNum)
        ? projectLoanCost({
            principal: principalNum,
            annualRatePercent: rateNum,
            tenureMonths: tenureNum,
            startDate,
            mode: repaymentMode,
            fees: isGold ? fees : undefined,
          })
        : null,
    [principalNum, rateNum, tenureNum, startDate, repaymentMode, fees, isGold]
  );

  const updateItem = (id: string, patch: Partial<GoldItem>) =>
    setItems(prev => prev.map(i => (i.id === id ? { ...i, ...patch } : i)));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (isGold) {
      if (!items.some(i => i.netWeightGrams > 0)) return setError('Add at least one gold item with its net weight');
      if (goldRateNum <= 0) return setError('Enter the gold rate per gram');
      if (ltvNow > ltvCapNum) {
        return setError(
          `Loan is ${ltvNow}% of the gold value, above the ${ltvCapNum}% LTV cap. Reduce the loan or add more gold.`
        );
      }
      if (repaymentMode === 'OVERDRAFT' && overdraftLimit && parseFloat(overdraftLimit) < principalNum) {
        return setError('Overdraft limit cannot be lower than the amount drawn');
      }
    }

    setLoading(true);
    try {
      const now = new Date().toISOString();
      await onSubmit({
        name,
        lender,
        type,
        principal: principalNum,
        interestRate: rateNum,
        tenureMonths: tenureNum,
        startDate: new Date(startDate).toISOString(),
        initialPaidEmis: parseInt(initialPaidEmis) || 0,
        linkedAccountId,
        repaymentMode,
        ...(isGold && {
          fees,
          goldDetails: {
            items: items.filter(i => i.netWeightGrams > 0),
            ratePerGram24K: goldRateNum,
            rateUpdatedAt: now,
            rateHistory: [{ date: now, ratePerGram24K: goldRateNum }],
            ltvCapPercent: ltvCapNum,
            overdraftLimit: repaymentMode === 'OVERDRAFT' ? parseFloat(overdraftLimit) || eligible : undefined,
            pledgeStatus: 'PLEDGED',
          },
        }),
      });
      onClose();
    } catch (err: any) {
      console.error(err);
      setError(err.response?.data?.error || err.message || 'Failed to create loan');
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  const modeInfo = MODES.find(m => m.value === repaymentMode);

  return (
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center bg-black/70 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="bg-[#1c1c1e] border border-white/5 rounded-3xl w-full max-w-lg shadow-xl animate-in fade-in zoom-in duration-200 my-4">
        <div className="flex items-center justify-between p-6 border-b border-white/5">
          <h2 className="text-xl font-bold text-white flex items-center gap-2">
            {isGold && <Coins className="w-5 h-5 text-amber-400" strokeWidth={2} />}
            {isGold ? 'Add Gold Loan' : 'Add New Loan'}
          </h2>
          <button onClick={onClose} className="text-gray-400 hover:text-white transition-colors">
            <X className="w-5 h-5" strokeWidth={2} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-3 bg-red-500/10 text-red-400 rounded-2xl text-sm border border-red-500/20">{error}</div>
          )}

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className={labelCls}>Loan Name</label>
              <input type="text" value={name} onChange={e => setName(e.target.value)} className={inputCls} required placeholder={isGold ? 'e.g. Muthoot Gold Loan' : 'e.g. Home Loan'} />
            </div>
            <div className="space-y-2">
              <label className={labelCls}>Lender</label>
              <input type="text" value={lender} onChange={e => setLender(e.target.value)} className={inputCls} placeholder="e.g. HDFC" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className={labelCls}>Type</label>
              <Select
                value={type}
                onChange={val => setType(val)}
                searchable={false}
                options={[
                  { value: 'PERSONAL', label: 'Personal Loan' },
                  { value: 'HOME', label: 'Home Loan' },
                  { value: 'AUTO', label: 'Auto Loan' },
                  { value: 'EDUCATION', label: 'Education Loan' },
                  { value: 'GOLD', label: 'Gold Loan' },
                  { value: 'OTHER', label: 'Other' },
                ]}
                className={inputCls}
              />
            </div>
            <div className="space-y-2">
              <label className={labelCls}>Linked Account</label>
              <Select
                value={linkedAccountId}
                onChange={val => setLinkedAccountId(val)}
                placeholder="Select account"
                options={accounts.map(acc => ({ value: acc.id, label: acc.name }))}
                className={inputCls}
              />
            </div>
          </div>

          {isGold && (
            <>
              <div className="space-y-2">
                <label className={labelCls}>Repayment Type</label>
                <div className="grid grid-cols-2 gap-2">
                  {MODES.map(m => (
                    <button
                      key={m.value}
                      type="button"
                      onClick={() => setRepaymentMode(m.value)}
                      className={`p-3 rounded-2xl border text-sm font-medium transition-all ${
                        repaymentMode === m.value
                          ? 'bg-gradient-to-r from-blue-500 to-purple-600 border-transparent text-white'
                          : 'bg-white/5 border-white/10 text-gray-400 hover:border-white/20'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
                {modeInfo && <p className="text-xs text-gray-500">{modeInfo.hint}</p>}
              </div>

              <div className="space-y-3 bg-white/5 border border-white/5 rounded-2xl p-4">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-amber-300">Pledged Gold</span>
                  <button
                    type="button"
                    onClick={() => setItems(prev => [...prev, emptyItem()])}
                    className="text-xs text-blue-400 hover:text-blue-300 flex items-center gap-1"
                  >
                    <Plus className="w-4 h-4" strokeWidth={2} /> Add item
                  </button>
                </div>

                {items.map(item => (
                  <div key={item.id} className="grid grid-cols-12 gap-2 items-center">
                    <input
                      type="text"
                      value={item.description}
                      onChange={e => updateItem(item.id, { description: e.target.value })}
                      placeholder="Chain, bangle…"
                      className="col-span-4 bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm"
                    />
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={item.netWeightGrams || ''}
                      onChange={e => updateItem(item.id, { netWeightGrams: parseFloat(e.target.value) || 0 })}
                      placeholder="Net g"
                      className="col-span-3 bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-sm font-mono"
                    />
                    <Select
                      value={String(item.karat)}
                      onChange={val => updateItem(item.id, { karat: parseInt(val) })}
                      searchable={false}
                      minMenuWidth={95}
                      options={KARATS.map(k => ({ value: String(k), label: `${k}K` }))}
                      className="col-span-3 w-full bg-white/5 border border-white/10 rounded-xl px-2.5 py-2 text-white text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setItems(prev => (prev.length > 1 ? prev.filter(i => i.id !== item.id) : prev))}
                      className="col-span-2 text-gray-500 hover:text-red-400 flex justify-center"
                      aria-label="Remove item"
                    >
                      <Trash2 className="w-5 h-5" strokeWidth={2} />
                    </button>
                  </div>
                ))}
                <p className="text-xs text-gray-500">Use the net weight (excluding stones and impurities) as assessed by the lender.</p>

                <GoldRateField value={goldRate} onChange={setGoldRate} />

                {goldValue > 0 && (
                  <div className="grid grid-cols-2 gap-3 text-sm">
                    <div>
                      <div className="text-xs text-gray-500">Gold value</div>
                      <div className="font-mono font-bold text-white">₹ {fmt(goldValue)}</div>
                    </div>
                    <div className="text-right">
                      <div className="text-xs text-gray-500">Max eligible loan</div>
                      <div className="font-mono font-bold text-emerald-400">₹ {fmt(eligible)}</div>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

          <div className="space-y-2">
            <label className={labelCls}>{isGold && repaymentMode === 'OVERDRAFT' ? 'Amount Drawn' : 'Principal Amount'}</label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">₹</span>
              <input type="number" step="0.01" value={principal} onChange={e => setPrincipal(e.target.value)} className="w-full bg-white/5 border border-white/10 rounded-2xl pl-8 pr-4 py-2 text-white font-mono text-lg" required placeholder="0.00" />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-4">
            <div className="space-y-2">
              <label className={labelCls}>Interest (% p.a.)</label>
              <input type="number" step="0.01" min="0" value={rate} onChange={e => setRate(e.target.value)} className={inputCls} required placeholder="8.5" />
            </div>
            <div className="space-y-2">
              <label className={labelCls}>Tenure (Mos)</label>
              <input type="number" min="1" value={tenure} onChange={e => setTenure(e.target.value)} className={inputCls} required placeholder="12" />
            </div>
            <div className="space-y-2">
              <label className={labelCls}>Start Date</label>
              <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} className={inputCls} required />
            </div>
          </div>

          {isGold && (
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className={labelCls}>LTV Cap (%)</label>
                <input
                  type="number"
                  step="0.1"
                  value={ltvCapTouched ? ltvCap : slabCap}
                  onChange={e => { setLtvCap(e.target.value); setLtvCapTouched(true); }}
                  className={inputCls}
                />
                <p className="text-xs text-gray-500">RBI slab for this amount: {slabCap}%</p>
              </div>
              {repaymentMode === 'OVERDRAFT' && (
                <div className="space-y-2">
                  <label className={labelCls}>Overdraft Limit</label>
                  <input type="number" value={overdraftLimit} onChange={e => setOverdraftLimit(e.target.value)} className={`${inputCls} font-mono`} placeholder={eligible ? String(eligible) : 'Sanctioned limit'} />
                </div>
              )}
            </div>
          )}

          {isGold && (
            <div className="space-y-2">
              <label className={labelCls}>Fees &amp; Charges (deducted upfront)</label>
              <div className="grid grid-cols-3 gap-2">
                <input type="number" min="0" value={processingFee} onChange={e => setProcessingFee(e.target.value)} className={`${inputCls} font-mono`} placeholder="Processing" />
                <input type="number" min="0" value={gst} onChange={e => setGst(e.target.value)} className={`${inputCls} font-mono`} placeholder="GST" />
                <input type="number" min="0" value={otherCharges} onChange={e => setOtherCharges(e.target.value)} className={`${inputCls} font-mono`} placeholder="Other" />
              </div>
            </div>
          )}

          {!isGold && (
            <div className="space-y-2">
              <label className={labelCls}>Already Paid EMIs</label>
              <input type="number" value={initialPaidEmis} onChange={e => setInitialPaidEmis(e.target.value)} className={inputCls} min="0" />
              <p className="text-xs text-gray-500">Auto-calculated based on start date. Adjust if needed.</p>
            </div>
          )}

          {isGold && goldValue > 0 && principalNum > 0 && ltvNow > ltvCapNum && (
            <div className="flex items-start gap-2 p-3 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-300 text-sm">
              <AlertTriangle className="w-5 h-5 shrink-0" strokeWidth={2} />
              <span>LTV {ltvNow}% is above the {ltvCapNum}% cap. Maximum eligible is ₹ {fmt(eligible)}.</span>
            </div>
          )}

          {projection && (
            <div className="bg-purple-500/10 border border-purple-500/20 rounded-2xl p-4 space-y-3">
              <div className="flex items-center gap-2 text-purple-300">
                <Calculator className="w-5 h-5" strokeWidth={2} />
                <span className="text-sm font-medium">Cost Summary</span>
              </div>
              <div className="grid grid-cols-2 gap-3 text-sm">
                {projection.emi !== undefined && (
                  <Row label="Monthly EMI" value={`₹ ${fmt(projection.emi)}`} />
                )}
                <Row label="Total interest" value={`₹ ${fmt(projection.totalInterest)}`} />
                {projection.totalFees > 0 && <Row label="Fees" value={`₹ ${fmt(projection.totalFees)}`} />}
                {projection.totalFees > 0 && <Row label="Cash received" value={`₹ ${fmt(projection.netDisbursed)}`} />}
                <Row label="Total payable" value={`₹ ${fmt(projection.totalPayable)}`} />
                {projection.effectiveAprPercent !== null && (
                  <Row label="Effective APR" value={`${projection.effectiveAprPercent}%`} />
                )}
                {isGold && repaymentMode !== 'EMI' && (
                  <Row label="Maturity" value={new Date(projection.maturityDate).toLocaleDateString()} />
                )}
              </div>
              {isGold && repaymentMode === 'OVERDRAFT' && (
                <p className="text-xs text-gray-500">Overdraft estimate assumes the drawn amount stays outstanding for the full tenure.</p>
              )}
            </div>
          )}

          <div className="flex justify-end pt-4 gap-3">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-2xl text-sm font-medium text-gray-300 hover:text-white hover:bg-white/10 transition-colors">Cancel</button>
            <button type="submit" disabled={loading} className="px-5 py-2 rounded-2xl text-sm font-bold text-white bg-gradient-to-r from-blue-500 to-purple-600 disabled:opacity-50 transition-all ml-auto">
              {loading ? 'Creating...' : 'Create Loan'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs text-gray-500">{label}</div>
      <div className="font-mono font-bold text-white">{value}</div>
    </div>
  );
}
