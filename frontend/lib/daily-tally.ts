/**
 * Daily Tally — pure client-side calculations.
 * Drafts are not persisted; they only become Transactions after user confirmation.
 */

import type { TransactionSplit } from './db-types';

export type DraftType = 'EXPENSE' | 'INCOME' | 'TRANSFER';

export type TallyAccountKind = 'ACCOUNT' | 'CARD';

/**
 * Unified view of bank accounts and credit cards. For cards, `balance` is the
 * negated outstanding, so spending lowers it exactly like a bank account.
 */
export interface TallyAccount {
  id: string;
  name: string;
  kind: TallyAccountKind;
  balance: number;
  isPiggyBank?: boolean;
}

/** What the user sees/types: balance for accounts, outstanding for cards. */
export const displayAmount = (kind: TallyAccountKind, balance: number) => (kind === 'CARD' ? -balance : balance);
export const balanceFromDisplay = (kind: TallyAccountKind, value: number) => (kind === 'CARD' ? -value : value);

export interface DraftTransaction {
  id: string;
  accountId: string;
  type: DraftType;
  amount: number;
  categoryId?: string;
  subCategoryId?: string;
  description?: string;
  transferAccountId?: string;
  tags?: string[];
  isSplit?: boolean;
  splits?: TransactionSplit[];
}

export interface AccountTally {
  accountId: string;
  appBalance: number;
  closingBalance: number;
  /** closing − app balance. Negative = money went out. */
  change: number;
  /** Net effect of drafts on this account. */
  logged: number;
  /** change − logged. Zero means the account is tallied. */
  remaining: number;
  isTallied: boolean;
}

const EPSILON = 0.005;

export const roundMoney = (n: number) => Math.round(n * 100) / 100;

const inrFormatter = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
export const formatINR = (n: number) => `₹${inrFormatter.format(Math.abs(n))}`;

/** Parses a user-typed amount; returns undefined for empty/invalid input. */
export function parseAmount(raw: string): number | undefined {
  const cleaned = raw.replace(/[,₹\s]/g, '');
  if (cleaned === '' || cleaned === '-' || cleaned === '.') return undefined;
  const n = Number(cleaned);
  return Number.isFinite(n) ? roundMoney(n) : undefined;
}

export function draftEffect(draft: DraftTransaction, accountId: string): number {
  if (draft.type === 'TRANSFER') {
    if (draft.accountId === accountId) return -draft.amount;
    if (draft.transferAccountId === accountId) return draft.amount;
    return 0;
  }
  if (draft.accountId !== accountId) return 0;
  return draft.type === 'INCOME' ? draft.amount : -draft.amount;
}

export function computeTally(
  accounts: { id: string; balance?: number }[],
  closingBalances: Record<string, number | undefined>,
  drafts: DraftTransaction[]
): AccountTally[] {
  return accounts
    .filter(a => closingBalances[a.id] !== undefined)
    .map(a => {
      const appBalance = a.balance || 0;
      const closingBalance = closingBalances[a.id] as number;
      const change = roundMoney(closingBalance - appBalance);
      const logged = roundMoney(drafts.reduce((sum, d) => sum + draftEffect(d, a.id), 0));
      const remaining = roundMoney(change - logged);
      return {
        accountId: a.id,
        appBalance,
        closingBalance,
        change,
        logged,
        remaining,
        isTallied: Math.abs(remaining) < EPSILON,
      };
    });
}

export function summarizeTally(tallies: AccountTally[], drafts: DraftTransaction[]) {
  // Net across accounts so transfers between own accounts cancel out.
  const netChange = roundMoney(tallies.reduce((s, t) => s + t.change, 0));
  const totalSpent = Math.max(0, -netChange);
  const totalReceived = Math.max(0, netChange);
  const expensesLogged = roundMoney(drafts.filter(d => d.type === 'EXPENSE').reduce((s, d) => s + d.amount, 0));
  const splitTxCount = drafts.filter(d => d.isSplit && d.splits && d.splits.length > 0).length;
  const splitItemCount = drafts.reduce((s, d) => s + (d.isSplit && d.splits ? d.splits.length : 0), 0);
  const totalRemaining = roundMoney(tallies.reduce((s, t) => s + Math.abs(t.remaining), 0));
  const totalToExplain = roundMoney(tallies.reduce((s, t) => s + Math.abs(t.change), 0));
  const allTallied = tallies.length > 0 && tallies.every(t => t.isTallied);
  return {
    totalSpent,
    totalReceived,
    expensesLogged,
    splitTxCount,
    splitItemCount,
    totalRemaining,
    totalToExplain,
    progress: totalToExplain === 0 ? (allTallied ? 1 : 0) : Math.max(0, Math.min(1, 1 - totalRemaining / totalToExplain)),
    allTallied,
    hasDrafts: drafts.length > 0,
  };
}

/** True when drafts have moved past the real change (e.g. logged more spending than happened). */
export const isOverLogged = (t: AccountTally) => !t.isTallied && t.remaining * t.change <= 0;

/** Suggest the draft type/amount that would close the remaining gap for an account. */
export function suggestFill(remaining: number): { type: DraftType; amount: number } | null {
  if (Math.abs(remaining) < EPSILON) return null;
  return remaining < 0
    ? { type: 'EXPENSE', amount: roundMoney(-remaining) }
    : { type: 'INCOME', amount: roundMoney(remaining) };
}
