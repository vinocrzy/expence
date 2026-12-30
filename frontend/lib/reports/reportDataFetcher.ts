import {
  accountService,
  budgetService,
  categoryService,
  creditCardService,
  getHouseholdId,
  getIncognitoFilterContext,
  householdSettingsService,
  loanService,
  transactionService,
} from '../localdb-services';
import {
  filterVisibleAccounts,
  filterVisibleCreditCards,
  filterVisibleTransactions,
} from '../incognito';
import { getLatestQuotes, getStockTransactionsByHousehold } from '../portfolio/repository';
import { buildReport, type ReportDataset } from './reportEngine';
import type { ReportFilters, ReportResult, ReportType } from './types';

/**
 * Loads all visible local-first household data needed for report generation.
 * Uses `getHouseholdId()` (never throws if `household_metadata` doc doesn't exist)
 * and strictly honors global Incognito Mode.
 */
export async function loadReportDataset(options?: { includeIncognito?: boolean }): Promise<ReportDataset> {
  const householdId = await getHouseholdId();
  const includeIncognito = options?.includeIncognito ?? false;

  const [
    incognitoCtx,
    allAccounts,
    allCreditCards,
    categories,
    allTransactions,
    loans,
    budgets,
    settings,
    stockTransactions,
    quotes,
  ] = await Promise.all([
    includeIncognito
      ? Promise.resolve({ incognitoMode: true, incognitoIds: new Set<string>() })
      : getIncognitoFilterContext(householdId),
    accountService.getAll(householdId),
    creditCardService.getAll(householdId),
    categoryService.getAll(householdId),
    transactionService.getAll(householdId, { includeIncognito: true }),
    loanService.getAll(householdId),
    budgetService.getAll(householdId),
    householdSettingsService.get(householdId),
    getStockTransactionsByHousehold({ householdId }).catch(() => []),
    getLatestQuotes().catch(() => ({})),
  ]);

  const accounts = includeIncognito
    ? allAccounts
    : filterVisibleAccounts(allAccounts, incognitoCtx.incognitoMode);
  const creditCards = includeIncognito
    ? allCreditCards
    : filterVisibleCreditCards(allCreditCards, incognitoCtx.incognitoMode);
  const transactions = includeIncognito
    ? allTransactions
    : filterVisibleTransactions(allTransactions, incognitoCtx.incognitoIds, incognitoCtx.incognitoMode);

  return {
    transactions,
    accounts,
    creditCards,
    categories,
    loans,
    budgets,
    settings,
    stockTransactions,
    quotes,
    now: new Date(),
  };
}

/**
 * Fetches local PouchDB data and builds a unified ReportResult.
 */
export async function fetchReportData(
  type: ReportType,
  filters: ReportFilters,
  options?: { includeIncognito?: boolean }
): Promise<ReportResult> {
  const dataset = await loadReportDataset(options);
  return buildReport(type, filters, dataset);
}
