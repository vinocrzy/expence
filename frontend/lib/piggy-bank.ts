/**
 * Piggy Bank — pure savings calculations derived from transactions.
 * Nothing here is persisted; stats, streaks and badges are recomputed on demand.
 */

export interface PiggyTx {
  amount: number;
  type: string;
  accountId: string;
  transferAccountId?: string;
  date: string;
}

export interface MonthFlow {
  in: number;
  out: number;
  net: number;
}

export interface PiggyBadge {
  id: string;
  label: string;
  description: string;
  unlocked: boolean;
}

export interface PiggyStats {
  thisMonth: MonthFlow;
  lastMonth: MonthFlow;
  /** this.net − last.net */
  diff: number;
  beatingLastMonth: boolean;
  /** Saving still needed this month to pass last month (save more than this; 0 when already beating). */
  toBeatLastMonth: number;
  goal?: number;
  goalProgress?: number; // 0..1
  /** Consecutive completed months that each beat the month before. */
  streak: number;
  bestStreak: number;
  bestMonthNet: number;
  totalSaved: number;
  badges: PiggyBadge[];
}

const ZERO: MonthFlow = { in: 0, out: 0, net: 0 };
const round = (n: number) => Math.round(n * 100) / 100;

export const monthKey = (d: Date | string) => {
  const date = typeof d === 'string' ? new Date(d) : d;
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
};

const shiftMonth = (key: string, delta: number) => {
  const [y, m] = key.split('-').map(Number);
  return monthKey(new Date(y, m - 1 + delta, 1));
};

/** Money moved into (+) or out of (−) the piggy bank by one transaction. */
export function piggyFlow(tx: PiggyTx, piggyId: string): number {
  if (tx.accountId === piggyId) return tx.type === 'INCOME' ? tx.amount : -tx.amount;
  if (tx.type === 'TRANSFER' && tx.transferAccountId === piggyId) return tx.amount;
  return 0;
}

export const isPiggyWithdrawal = (tx: Pick<PiggyTx, 'accountId' | 'type'>, piggyId?: string) =>
  !!piggyId && tx.accountId === piggyId && tx.type !== 'INCOME';

export function monthlyFlows(txs: PiggyTx[], piggyId: string): Map<string, MonthFlow> {
  const map = new Map<string, MonthFlow>();
  for (const tx of txs) {
    const flow = piggyFlow(tx, piggyId);
    if (!flow) continue;
    const key = monthKey(tx.date);
    const m = map.get(key) ?? { in: 0, out: 0, net: 0 };
    if (flow > 0) m.in = round(m.in + flow);
    else m.out = round(m.out - flow);
    m.net = round(m.in - m.out);
    map.set(key, m);
  }
  return map;
}

const BADGE_DEFS: { id: string; label: string; description: string }[] = [
  { id: 'first_coin', label: 'First Coin', description: 'Put money into your piggy bank' },
  { id: 'beat_last', label: 'Better Than Before', description: 'Save more than the previous month' },
  { id: 'saver_1k', label: '₹1K Month', description: 'Save ₹1,000 in a month' },
  { id: 'saver_10k', label: '₹10K Month', description: 'Save ₹10,000 in a month' },
  { id: 'saver_50k', label: '₹50K Month', description: 'Save ₹50,000 in a month' },
  { id: 'hands_off', label: 'Hands Off', description: 'Finish a month with deposits and no withdrawals' },
  { id: 'goal_crusher', label: 'Goal Crusher', description: 'Reach your monthly savings goal' },
  { id: 'streak_3', label: '3-Month Streak', description: 'Beat the previous month 3 months in a row' },
  { id: 'streak_6', label: '6-Month Streak', description: 'Beat the previous month 6 months in a row' },
];

export function computePiggyStats(txs: PiggyTx[], piggyId: string, goal?: number, now = new Date()): PiggyStats {
  const flows = monthlyFlows(txs, piggyId);
  const current = monthKey(now);
  const previous = shiftMonth(current, -1);
  const thisMonth = flows.get(current) ?? ZERO;
  const lastMonth = flows.get(previous) ?? ZERO;

  const beats = (key: string) => {
    const net = (flows.get(key) ?? ZERO).net;
    return net > 0 && net > (flows.get(shiftMonth(key, -1)) ?? ZERO).net;
  };

  // Walk every month from the first piggy activity up to now.
  const keys = [...flows.keys()].sort();
  const months: string[] = [];
  if (keys.length) {
    for (let k = keys[0]; k <= current; k = shiftMonth(k, 1)) months.push(k);
  }

  let bestStreak = 0;
  let run = 0;
  for (const k of months) {
    run = beats(k) ? run + 1 : 0;
    bestStreak = Math.max(bestStreak, run);
  }

  let streak = 0;
  for (let k = previous; months.includes(k) && beats(k); k = shiftMonth(k, -1)) streak++;

  const completed = months.filter(k => k < current);
  const nets = [...flows.values()].map(f => f.net);
  const bestMonthNet = nets.length ? Math.max(...nets) : 0;
  const totalSaved = round(nets.reduce((s, n) => s + n, 0));
  const anyBeatWithHistory = months.some(k => beats(k) && (flows.get(shiftMonth(k, -1)) ?? ZERO).net > 0);

  const unlocked: Record<string, boolean> = {
    first_coin: [...flows.values()].some(f => f.in > 0),
    beat_last: anyBeatWithHistory,
    saver_1k: bestMonthNet >= 1000,
    saver_10k: bestMonthNet >= 10000,
    saver_50k: bestMonthNet >= 50000,
    hands_off: completed.some(k => {
      const f = flows.get(k);
      return !!f && f.in > 0 && f.out === 0;
    }),
    goal_crusher: !!goal && goal > 0 && nets.some(n => n >= goal),
    streak_3: bestStreak >= 3,
    streak_6: bestStreak >= 6,
  };

  const beatingLastMonth = thisMonth.net > 0 && thisMonth.net > lastMonth.net;

  return {
    thisMonth,
    lastMonth,
    diff: round(thisMonth.net - lastMonth.net),
    beatingLastMonth,
    toBeatLastMonth: beatingLastMonth ? 0 : round(Math.max(lastMonth.net, 0) - thisMonth.net),
    goal: goal && goal > 0 ? goal : undefined,
    goalProgress: goal && goal > 0 ? Math.max(0, Math.min(1, thisMonth.net / goal)) : undefined,
    streak,
    bestStreak,
    bestMonthNet,
    totalSaved,
    badges: BADGE_DEFS.map(b => ({ ...b, unlocked: !!unlocked[b.id] })),
  };
}
