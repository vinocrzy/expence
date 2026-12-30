/**
 * Incognito visibility filter helpers.
 * Pure, non-destructive functions that filter out incognito accounts, cards,
 * and their associated transactions whenever Incognito Mode is disabled.
 */

import type { Account, CreditCard, Transaction } from './db-types';

export interface IncognitoFilterContext {
  incognitoMode: boolean;
  incognitoIds: Set<string>;
}

/**
 * Collects the IDs of all bank accounts and credit cards marked as incognito.
 */
export function getIncognitoIds(
  accounts: Pick<Account, 'id' | 'isIncognito'>[],
  creditCards: Pick<CreditCard, 'id' | 'isIncognito'>[]
): Set<string> {
  const ids = new Set<string>();
  for (const acc of accounts) {
    if (acc.isIncognito) ids.add(acc.id);
  }
  for (const card of creditCards) {
    if (card.isIncognito) ids.add(card.id);
  }
  return ids;
}

/**
 * Returns true if a transaction belongs to (or transfers to) an incognito account or card.
 */
export function isIncognitoTransaction(
  tx: Pick<Transaction, 'accountId' | 'transferAccountId'>,
  incognitoIds: Set<string>
): boolean {
  if (incognitoIds.size === 0) return false;
  if (incognitoIds.has(tx.accountId)) return true;
  if (tx.transferAccountId && incognitoIds.has(tx.transferAccountId)) return true;
  return false;
}

/**
 * Returns visible accounts. When Incognito Mode is disabled, incognito accounts are excluded.
 */
export function filterVisibleAccounts<T extends Pick<Account, 'isIncognito'>>(
  accounts: T[],
  incognitoMode: boolean
): T[] {
  if (incognitoMode) return accounts;
  return accounts.filter((a) => !a.isIncognito);
}

/**
 * Returns visible credit cards. When Incognito Mode is disabled, incognito cards are excluded.
 */
export function filterVisibleCreditCards<T extends Pick<CreditCard, 'isIncognito'>>(
  creditCards: T[],
  incognitoMode: boolean
): T[] {
  if (incognitoMode) return creditCards;
  return creditCards.filter((c) => !c.isIncognito);
}

/**
 * Returns visible transactions. When Incognito Mode is disabled, any transaction
 * associated with an incognito account or card (as source or transfer destination) is excluded.
 */
export function filterVisibleTransactions<T extends Pick<Transaction, 'accountId' | 'transferAccountId'>>(
  transactions: T[],
  incognitoIds: Set<string>,
  incognitoMode: boolean
): T[] {
  if (incognitoMode || incognitoIds.size === 0) return transactions;
  return transactions.filter((tx) => !isIncognitoTransaction(tx, incognitoIds));
}

/**
 * Returns visible recurring items. Items linked to an incognito account/card are excluded
 * when Incognito Mode is disabled.
 */
export function filterVisibleRecurring<T extends { accountId?: string }>(
  items: T[],
  incognitoIds: Set<string>,
  incognitoMode: boolean
): T[] {
  if (incognitoMode || incognitoIds.size === 0) return items;
  return items.filter((item) => !item.accountId || !incognitoIds.has(item.accountId));
}
