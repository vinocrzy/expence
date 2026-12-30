import { describe, expect, it } from 'vitest';
import {
  filterVisibleAccounts,
  filterVisibleCreditCards,
  filterVisibleRecurring,
  filterVisibleTransactions,
  getIncognitoIds,
  isIncognitoTransaction,
} from './incognito';

const accounts = [
  { id: 'acc-1', name: 'Main Bank', isIncognito: false },
  { id: 'acc-2', name: 'Secret Savings', isIncognito: true },
  { id: 'acc-3', name: 'Wallet' },
];

const cards = [
  { id: 'cc-1', name: 'Everyday Card', isIncognito: false },
  { id: 'cc-2', name: 'Hidden Card', isIncognito: true },
];

const transactions = [
  { id: 'tx-1', accountId: 'acc-1', amount: 500 },
  { id: 'tx-2', accountId: 'acc-2', amount: 1200 },
  { id: 'tx-3', accountId: 'cc-1', amount: 300 },
  { id: 'tx-4', accountId: 'cc-2', amount: 900 },
  { id: 'tx-5', accountId: 'acc-1', transferAccountId: 'acc-2', amount: 400 },
  { id: 'tx-6', accountId: 'acc-3', transferAccountId: 'acc-1', amount: 100 },
];

describe('incognito helpers', () => {
  it('collects IDs of incognito accounts and credit cards', () => {
    const ids = getIncognitoIds(accounts, cards);
    expect(Array.from(ids).sort()).toEqual(['acc-2', 'cc-2']);
  });

  it('identifies transactions by source or transfer destination', () => {
    const ids = getIncognitoIds(accounts, cards);
    expect(isIncognitoTransaction(transactions[0], ids)).toBe(false);
    expect(isIncognitoTransaction(transactions[1], ids)).toBe(true);
    expect(isIncognitoTransaction(transactions[3], ids)).toBe(true);
    expect(isIncognitoTransaction(transactions[4], ids)).toBe(true);
    expect(isIncognitoTransaction(transactions[5], ids)).toBe(false);
  });

  it('excludes incognito accounts and cards when mode is disabled', () => {
    expect(filterVisibleAccounts(accounts, false).map((a) => a.id)).toEqual(['acc-1', 'acc-3']);
    expect(filterVisibleCreditCards(cards, false).map((c) => c.id)).toEqual(['cc-1']);
  });

  it('includes all accounts and cards when mode is enabled', () => {
    expect(filterVisibleAccounts(accounts, true).map((a) => a.id)).toEqual(['acc-1', 'acc-2', 'acc-3']);
    expect(filterVisibleCreditCards(cards, true).map((c) => c.id)).toEqual(['cc-1', 'cc-2']);
  });

  it('filters transactions without mutating source array', () => {
    const ids = getIncognitoIds(accounts, cards);
    const hidden = filterVisibleTransactions(transactions, ids, false);
    expect(hidden.map((t) => t.id)).toEqual(['tx-1', 'tx-3', 'tx-6']);

    const shown = filterVisibleTransactions(transactions, ids, true);
    expect(shown.map((t) => t.id)).toEqual(['tx-1', 'tx-2', 'tx-3', 'tx-4', 'tx-5', 'tx-6']);
    expect(transactions).toHaveLength(6);
  });

  it('filters recurring items linked to incognito accounts when mode is disabled', () => {
    const ids = getIncognitoIds(accounts, cards);
    const items = [
      { id: 'r1', accountId: 'acc-1' },
      { id: 'r2', accountId: 'acc-2' },
      { id: 'r3' },
      { id: 'r4', accountId: 'cc-2' },
    ];
    expect(filterVisibleRecurring(items, ids, false).map((i) => i.id)).toEqual(['r1', 'r3']);
    expect(filterVisibleRecurring(items, ids, true).map((i) => i.id)).toEqual(['r1', 'r2', 'r3', 'r4']);
  });
});
