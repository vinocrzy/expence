/**
 * Local Database Service Layer (PouchDB)
 * All CRUD operations for local-first data management
 * Replaces backend API calls
 */

import { 
  accountsDB, 
  categoriesDB, 
  transactionsDB, 
  creditcardsDB, 
  loansDB, 
  budgetsDB,
  sharedDB, // New shared DB
  settingsDB, // Household settings DB
  initDB 
} from './pouchdb';
import { v4 as uuidv4 } from 'uuid';
import type {
  Account,
  Category,
  Transaction,
  CreditCard,
  Loan,
  LoanPayment,
  Budget,
  Household,
  SharedTransaction,
  SharedAccountBalance,
  EnvelopeTransfer,
  EnvelopeState,
  HouseholdSettings,
  SalaryCycleSettings,
  PantrySettings,
  SubscriptionSettings,
} from './db-types';
import { applyRollover, calculateEnvelopeState, getBudgetPeriodWindow } from './budget-engine';
import { getSplitPreviewLabel, normalizeSplits, validateSplitPayload } from './split-utils';
import {
  getIncognitoIds,
  filterVisibleAccounts,
  filterVisibleCreditCards,
  filterVisibleTransactions,
  filterVisibleRecurring,
  type IncognitoFilterContext,
} from './incognito';
import {
  addMonths,
  allocateEmiPayment,
  allocateLedgerPayment,
  calculateEmi,
  calculateGoldValue,
  calculateLtvPercent,
  computeLedgerPosition,
  isLedgerMode,
  remainingEmiMonths,
  round2,
  toDayNumber,
} from './loan-math';

// Helper to generate IDs
const generateId = () => uuidv4();

// Helper to handle PouchDB 404s
const safeGet = async <T>(db: PouchDB.Database, id: string): Promise<T | undefined> => {
  try {
    const doc = await db.get(id);
    return doc as unknown as T;
  } catch (err: any) {
    if (err.status === 404) return undefined;
    throw err;
  }
};
// getHouseholdId moved to bottom to be near setter


// Ensure indexes are created before we do too much
// We can call this lazily or let the app init call it.
// For safety, we can call it in services if needed, but better to call it once in app entry.
// For now, I'll rely on the app calling initDB or calling it lazily here if I see issues.
initDB();

// ============================================
// ACCOUNT OPERATIONS
// ============================================

export const accountService = {
  async getAll(householdId: string): Promise<Account[]> {
    const result = await accountsDB.find({
      selector: {
        householdId: { $eq: householdId }
      }
    });
    
    return result.docs.filter((doc: any) => doc._id !== 'household_metadata') as unknown as Account[];
  },

  async getAllActive(householdId: string, options?: { includeIncognito?: boolean }): Promise<Account[]> {
    const result = await accountsDB.find({
      selector: {
        householdId: { $eq: householdId },
        isArchived: { $ne: true }
      }
    });
    
    const active = result.docs.filter((doc: any) => doc._id !== 'household_metadata') as unknown as Account[];
    if (options?.includeIncognito) return active;
    const { incognitoMode } = await getIncognitoFilterContext(householdId);
    return filterVisibleAccounts(active, incognitoMode);
  },

  async getById(id: string): Promise<Account | undefined> {
    return safeGet<Account>(accountsDB, id);
  },

  async create(data: Omit<Account, 'id' | 'createdAt' | 'updatedAt' | 'householdId'>): Promise<Account> {
    const householdId = await getHouseholdId();
    const user = getCurrentUser();
    const now = new Date().toISOString();
    const id = generateId();
    const account: Account = {
      ...data,
      id,
      householdId,
      userId: user?.id,
      createdByName: user?.name,
      createdAt: now,
      updatedAt: now,
    };
    // PouchDB requires _id
    const docToSave = { ...account, _id: id };
    const response = await accountsDB.put(docToSave);
    
    return { ...account, _rev: response.rev };
  },

  async update(id: string, data: Partial<Account>): Promise<Account> {
    const doc = await accountsDB.get(id) as any;
    const updatedDoc = {
      ...doc,
      ...data,
      updatedAt: new Date().toISOString(),
      _id: id,
      _rev: doc._rev
    };
    const response = await accountsDB.put(updatedDoc);
    
    return { ...updatedDoc, _rev: response.rev };
  },

  async delete(id: string): Promise<void> {
    try {
      const doc = await accountsDB.get(id);
      await accountsDB.remove(doc);
    } catch (err: any) {
      if (err.status !== 404) throw err;
    }
  },


  async archive(id: string): Promise<Account> {
    return this.update(id, { isArchived: true });
  },

  async getPiggyBank(householdId: string): Promise<Account | undefined> {
    const accounts = await this.getAllActive(householdId, { includeIncognito: true });
    return accounts.find(a => a.isPiggyBank);
  },

  /** Marks one account as the piggy bank (unmarking any other); pass null to clear. */
  async setPiggyBank(id: string | null): Promise<void> {
    const householdId = await getHouseholdId();
    const accounts = await this.getAll(householdId);
    for (const acc of accounts) {
      const shouldBe = acc.id === id;
      if (!!acc.isPiggyBank !== shouldBe) await this.update(acc.id, { isPiggyBank: shouldBe });
    }
  },

  async hasTransactions(id: string): Promise<boolean> {
    const result = await transactionsDB.find({
      selector: {
        accountId: { $eq: id }
      },
      limit: 1
    });
    return result.docs.length > 0;
  },


  async calculateTotalBalance(householdId: string, options?: { includeIncognito?: boolean }): Promise<number> {
    const accounts = await this.getAllActive(householdId, options);
    return accounts.reduce((sum, acc) => sum + (acc.balance || 0), 0);
  },
};

// ============================================
// CATEGORY OPERATIONS
// ============================================

export const categoryService = {
  async getAll(householdId: string): Promise<Category[]> {
    const result = await categoriesDB.find({
      selector: {
        householdId: { $eq: householdId }
      }
    });
    return result.docs as unknown as Category[];
  },

  async getByType(householdId: string, type: string): Promise<Category[]> {
    const result = await categoriesDB.find({
      selector: {
        householdId: { $eq: householdId },
        type: { $eq: type }
      }
    });
    return result.docs as unknown as Category[];
  },

  async getById(id: string): Promise<Category | undefined> {
    return safeGet<Category>(categoriesDB, id);
  },

  async create(data: Omit<Category, 'id' | 'createdAt' | 'updatedAt' | 'householdId'>): Promise<Category> {
    const householdId = await getHouseholdId();
    const now = new Date().toISOString();
    const id = generateId();
    
    const category: Category = {
      ...data,
      id,
      householdId,
      createdAt: now,
      updatedAt: now
    };
    const docToSave = { ...category, _id: id };
    const response = await categoriesDB.put(docToSave);
    return { ...category, _rev: response.rev };
  },


  async update(id: string, data: Partial<Category>): Promise<Category> {
    const doc = await categoriesDB.get(id) as any;
    const updatedDoc = {
      ...doc,
      ...data,
      updatedAt: new Date().toISOString(),
      _id: id,
      _rev: doc._rev
    };
    const response = await categoriesDB.put(updatedDoc);
    return { ...updatedDoc, _rev: response.rev };
  },

  async delete(id: string): Promise<void> {
    try {
      const doc = await categoriesDB.get(id);
      await categoriesDB.remove(doc);
    } catch (err: any) {
      if (err.status !== 404) throw err;
    }
  },
};

// ============================================
// TRANSACTION OPERATIONS
// ============================================

/**
 * Applies a transfer's effect on its destination. `delta` is the money moved in
 * (negative to revert). Bank accounts gain balance; credit cards (e.g. bill
 * payments) have their outstanding reduced.
 */
async function applyTransferToDestination(destinationId: string, delta: number, now: string): Promise<void> {
  try {
    const accountDoc = await accountsDB.get(destinationId) as any;
    await accountsDB.put({ ...accountDoc, balance: (accountDoc.balance || 0) + delta, updatedAt: now });
  } catch (err: any) {
    if (err.status !== 404) throw err;
    const ccDoc = await creditcardsDB.get(destinationId) as any;
    await creditcardsDB.put({
      ...ccDoc,
      currentOutstanding: Number(ccDoc.currentOutstanding || 0) - delta,
      updatedAt: now,
    });
  }
}

export const transactionService = {
  async getAll(householdId: string, options?: { includeIncognito?: boolean }): Promise<Transaction[]> {
    const result = await transactionsDB.find({
      selector: {
        householdId: { $eq: householdId },
        date: { $gt: null }
      },
      limit: 10000
    });
    const sorted = (result.docs as unknown as Transaction[]).sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
    );
    if (options?.includeIncognito) return sorted;
    const { incognitoMode, incognitoIds } = await getIncognitoFilterContext(householdId);
    return filterVisibleTransactions(sorted, incognitoIds, incognitoMode);
  },

  async getByDateRange(
    householdId: string,
    startDate: Date,
    endDate: Date,
    options?: { includeIncognito?: boolean }
  ): Promise<Transaction[]> {
    const startStr = startDate.toISOString();
    const endStr = endDate.toISOString();

    const result = await transactionsDB.find({
      selector: {
        householdId: { $eq: householdId },
        date: {
          $gte: startStr,
          $lte: endStr
        }
      },
      limit: 10000
    });
    const sorted = (result.docs as unknown as Transaction[]).sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
    );
    if (options?.includeIncognito) return sorted;
    const { incognitoMode, incognitoIds } = await getIncognitoFilterContext(householdId);
    return filterVisibleTransactions(sorted, incognitoIds, incognitoMode);
  },

  async getByAccount(accountId: string): Promise<Transaction[]> {
    // PouchDB find sort requires the sort field to be in the selector (sometimes)
    // or an index. We created index on accountId and on date.
    // Compound index?
    // If simple find fails to sort by date, we might sort in memory.
    const result = await transactionsDB.find({
      selector: {
        accountId: { $eq: accountId },
        date: { $gt: null }
      },
      limit: 10000
    });
    return (result.docs as unknown as Transaction[]).sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
    );
  },

  async getByCategory(categoryId: string): Promise<Transaction[]> {
    const result = await transactionsDB.find({
      selector: {
        date: { $gt: null }
      },
      limit: 10000
    });
    return (result.docs as unknown as Transaction[])
      .filter(
        t =>
          t.categoryId === categoryId ||
          (t.isSplit && t.splits?.some(s => s.categoryId === categoryId))
      )
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  },

  async getById(id: string): Promise<Transaction | undefined> {
    return safeGet<Transaction>(transactionsDB, id);
  },

  async create(data: Omit<Transaction, 'id' | 'createdAt' | 'updatedAt' | 'householdId'>): Promise<Transaction> {
    const householdId = await getHouseholdId();
    const user = getCurrentUser();
    const now = new Date().toISOString();
    
    // Update account balance
    // We need to fetch account, modify, save.
    // Update account balance or credit card outstanding
    try {
        let accountDoc;
        try {
            accountDoc = await accountsDB.get(data.accountId) as any;
            const currentBalance = accountDoc.balance || 0;
            const newBalance = data.type === 'INCOME' 
                ? currentBalance + data.amount
                : currentBalance - data.amount; // EXPENSE, TRANSFER, DEBT, INVESTMENT all decrease balance
            
            await accountsDB.put({
                ...accountDoc,
                balance: newBalance,
                updatedAt: now
            });
        } catch (err: any) {
            if (err.status === 404) {
                try {
                     console.log('Attempting to update Credit Card balance for:', data.accountId);
                     const ccDoc = await creditcardsDB.get(data.accountId) as any;
                     console.log('Found Credit Card doc:', ccDoc);
                     
                     const currentOutstanding = Number(ccDoc.currentOutstanding || 0);
                     console.log('Current Outstanding:', currentOutstanding);

                     const newOutstanding = (data.type === 'EXPENSE' || data.type === 'DEBT')
                        ? currentOutstanding + Number(data.amount)
                        : currentOutstanding - Number(data.amount);
                     
                     console.log('New Outstanding:', newOutstanding);

                     await creditcardsDB.put({
                        ...ccDoc,
                        currentOutstanding: newOutstanding,
                        updatedAt: now
                     });
                     console.log('Credit Card updated successfully');
                } catch (ccErr) {
                    console.error('Account/Card not found for transaction', ccErr);
                }
            } else {
                throw err;
            }
        }
    } catch (err: any) {
        console.error('Failed to update balance', err);
    }

    // Handle Transfer Destination Account
    if (data.type === 'TRANSFER' && data.transferAccountId) {
        try {
            await applyTransferToDestination(data.transferAccountId, data.amount, now);
        } catch (err: any) {
            console.error('Failed to update transfer account balance', err);
        }
    }

    const id = generateId();
    const transaction: Transaction = {
      ...data,
      id,
      householdId,
      userId: user?.id,
      createdByName: user?.name,
      userColor: user?.color,
      createdAt: now,
      updatedAt: now
    };

    const docToSave = { ...transaction, _id: id };
    const response = await transactionsDB.put(docToSave);
    return { ...transaction, _rev: response.rev };
  },

  async saveSplitTransaction(data: Omit<Transaction, 'id' | 'createdAt' | 'updatedAt' | 'householdId'>): Promise<Transaction> {
    if (data.isSplit) {
        const cleanedSplits = normalizeSplits(data.splits || []);
        const check = validateSplitPayload(data.amount, cleanedSplits, { minSplits: 2 });
        if (!check.valid) {
            throw new Error(check.error || 'Split transaction validation failed');
        }
        return this.create({
            ...data,
            categoryId: undefined,
            subCategoryId: undefined,
            splits: cleanedSplits,
        });
    }
    return this.create(data);
  },

  async update(id: string, data: Partial<Transaction>): Promise<Transaction> {
    const oldTxDoc = await transactionsDB.get(id) as any;
    const oldTx = oldTxDoc as Transaction;
    const now = new Date().toISOString();

    let sanitizedData: Partial<Transaction> = data;
    if (data.isSplit) {
        const targetAmount = data.amount ?? oldTx.amount;
        const targetSplits = normalizeSplits(data.splits ?? oldTx.splits ?? []);
        const check = validateSplitPayload(targetAmount, targetSplits, { minSplits: 2 });
        if (!check.valid) {
            throw new Error(check.error || 'Split transaction validation failed');
        }
        sanitizedData = {
            ...data,
            categoryId: undefined,
            subCategoryId: undefined,
            splits: targetSplits,
        };
    }

    // Revert old transaction effect on account or credit card
    try {
        let accountDoc;
        try {
            accountDoc = await accountsDB.get(oldTx.accountId) as any;
            if (accountDoc) {
              let balance = accountDoc.balance || 0;
              
              // Revert old
              balance = oldTx.type === 'INCOME'
                ? balance - oldTx.amount
                : balance + oldTx.amount;
                
              // Apply new
              const newAmount = data.amount ?? oldTx.amount;
              const newType = data.type ?? oldTx.type;
              
              balance = newType === 'INCOME'
                ? balance + newAmount
                : balance - newAmount;
    
              await accountsDB.put({
                ...accountDoc,
                balance,
                updatedAt: now
              });
            }
        } catch (err: any) {
             if (err.status === 404) {
                 // Try CreditCard
                 try {
                     const ccDoc = await creditcardsDB.get(oldTx.accountId) as any;
                     if (ccDoc) {
                         let outstanding = ccDoc.currentOutstanding || 0;

                         // Revert old: Income (Payment) meant lower debt, so revert means add back. Expense meant higher debt, so revert means subtract.
                         outstanding = oldTx.type === 'INCOME'
                            ? outstanding + oldTx.amount
                            : outstanding - oldTx.amount;

                         // Apply new
                         const newAmount = data.amount ?? oldTx.amount;
                         const newType = data.type ?? oldTx.type;
                         
                         outstanding = newType === 'EXPENSE' || newType === 'DEBT'
                            ? outstanding + newAmount
                            : outstanding - newAmount;

                         await creditcardsDB.put({
                             ...ccDoc,
                             currentOutstanding: outstanding,
                             updatedAt: now
                         });
                     }
                 } catch (ccErr) {}
             }
        }
    } catch (err) {
        // ignore account update error?
    }

    // Revert old transfer effect on destination account
    if (oldTx.type === 'TRANSFER' && oldTx.transferAccountId) {
        try {
            await applyTransferToDestination(oldTx.transferAccountId, -oldTx.amount, now);
        } catch (err) {
            console.error('Failed to revert old transfer account balance', err);
        }
    }

    // Apply new transfer effect on destination account
    const newType = data.type ?? oldTx.type;
    const newAmount = data.amount ?? oldTx.amount;
    const newTransferAccountId = data.transferAccountId ?? oldTx.transferAccountId;

    if (newType === 'TRANSFER' && newTransferAccountId) {
         try {
            await applyTransferToDestination(newTransferAccountId, newAmount, now);
        } catch (err) {
            console.error('Failed to apply new transfer account balance', err);
        }
    }

    const updatedDoc = { 
      ...oldTxDoc, 
      ...sanitizedData, 
      date: (sanitizedData.date as any) instanceof Date ? (sanitizedData.date as any).toISOString() : (sanitizedData.date || oldTxDoc.date),
      updatedAt: now,
      _id: id,
      _rev: oldTxDoc._rev
    };
    const response = await transactionsDB.put(updatedDoc);

    // Clear stale auto-ingested pantry entries if grocery-relevant fields changed
    const pantryFieldsChanged =
      data.description !== undefined ||
      data.categoryId !== undefined ||
      data.subCategoryId !== undefined ||
      data.isSplit !== undefined ||
      data.splits !== undefined ||
      (data.type !== undefined && data.type !== oldTx.type);

    if (pantryFieldsChanged && oldTx.type === 'EXPENSE' && oldTx.householdId) {
      try {
        const { pantryService } = await import('./pantry-service');
        await pantryService.removeEntriesForTransaction(oldTx.householdId, id);
      } catch (err) {
        console.warn('Skipped pantry sync cleanup on transaction update:', err);
      }
    }

    return { ...updatedDoc, _rev: response.rev } as Transaction;
  },

  async bulkUpdate(ids: string[], data: Partial<Transaction>): Promise<void> {
    const now = new Date().toISOString();
    const docs = await Promise.all(ids.map(id => transactionsDB.get(id)));
    
    // Check if we need to update account balances (only if amount/type changed - unlikely for bulk edit category)
    // For now assuming bulk edit is mostly for categories/descriptions/dates which don't affect balance.
    // If we allow bulk moving accounts, we need complex logic.
    // Let's restrict bulk update to non-financial fields for now safely.
    
    const updatedDocs = docs.map((doc: any) => ({
        ...doc,
        ...data,
        updatedAt: now,
        _id: doc._id,
        _rev: doc._rev
    }));

    await transactionsDB.bulkDocs(updatedDocs);
  },

  async delete(id: string): Promise<void> {
    const txDoc = await transactionsDB.get(id) as any;
    const tx = txDoc as Transaction;

    try {
        let accountDoc;
        try {
            accountDoc = await accountsDB.get(tx.accountId) as any;
            if (accountDoc) {
              let balance = accountDoc.balance || 0;
              balance = tx.type === 'INCOME'
                ? balance - tx.amount
                : balance + tx.amount;
                
              await accountsDB.put({
                ...accountDoc,
                balance,
                updatedAt: new Date().toISOString()
              });
            }
        } catch (err: any) {
             if (err.status === 404) {
                 // Try CreditCard
                 try {
                     const ccDoc = await creditcardsDB.get(tx.accountId) as any;
                     let outstanding = ccDoc.currentOutstanding || 0;
                     // Reverse effect: Income (Payment) lowered debt, so delete means raise it. Expense raised debt, so delete means lower it.
                     outstanding = tx.type === 'INCOME'
                        ? outstanding + tx.amount
                        : outstanding - tx.amount;
                     
                     await creditcardsDB.put({
                         ...ccDoc,
                         currentOutstanding: outstanding,
                         updatedAt: new Date().toISOString()
                     });
                 } catch (ccErr) {}
             }
        }
    } catch (err) {
        // ignore
    }

    // Revert transfer effect on destination account
    if (tx.type === 'TRANSFER' && tx.transferAccountId) {
        try {
            await applyTransferToDestination(tx.transferAccountId, -tx.amount, new Date().toISOString());
        } catch (err) {
             console.error('Failed to revert transfer account balance on delete', err);
        }
    }

    await transactionsDB.remove(txDoc);

    // Reverse any linked pantry ledger entries so deleted purchases don't leave ghost stock
    if (tx.type === 'EXPENSE' && tx.householdId) {
      try {
        const { pantryService } = await import('./pantry-service');
        await pantryService.removeEntriesForTransaction(tx.householdId, id);
      } catch (err) {
        console.warn('Skipped pantry cleanup on transaction delete:', err);
      }
    }
  },

  async getTotalIncome(householdId: string, startDate: Date, endDate: Date): Promise<number> {
    const transactions = await this.getByDateRange(householdId, startDate, endDate);
    return transactions
      .filter(t => t.type === 'INCOME')
      .reduce((sum, t) => sum + t.amount, 0);
  },

  async getTotalExpense(householdId: string, startDate: Date, endDate: Date): Promise<number> {
    const transactions = await this.getByDateRange(householdId, startDate, endDate);
    return transactions
      .filter(t => t.type === 'EXPENSE')
      .reduce((sum, t) => sum + t.amount, 0);
  },

  async getTotalInvestments(householdId: string, startDate: Date, endDate: Date): Promise<number> {
    const transactions = await this.getByDateRange(householdId, startDate, endDate);
    return transactions
      .filter(t => t.type === 'INVESTMENT')
      .reduce((sum, t) => sum + t.amount, 0);
  },

  // Get all unique tags across all transactions
  async getAllTags(householdId: string): Promise<string[]> {
    const transactions = await this.getAll(householdId);
    const tagSet = new Set<string>();
    transactions.forEach(t => {
      if (t.tags && Array.isArray(t.tags)) {
        t.tags.forEach(tag => tagSet.add(tag));
      }
    });
    return Array.from(tagSet).sort();
  },

  // Get all transactions matching a specific tag
  async getByTag(householdId: string, tag: string): Promise<Transaction[]> {
    const transactions = await this.getAll(householdId);
    return transactions.filter(t => t.tags && t.tags.includes(tag));
  },
};

// ============================================
// CREDIT CARD OPERATIONS
// ============================================

export const creditCardService = {
  async getAll(householdId: string): Promise<CreditCard[]> {
    const result = await creditcardsDB.find({
      selector: { householdId: { $eq: householdId } }
    });
    return result.docs as unknown as CreditCard[];
  },

  async getAllActive(householdId: string, options?: { includeIncognito?: boolean }): Promise<CreditCard[]> {
    const result = await creditcardsDB.find({
      selector: { 
        householdId: { $eq: householdId },
        isArchived: { $ne: true }
      }
    });
    const active = result.docs as unknown as CreditCard[];
    if (options?.includeIncognito) return active;
    const { incognitoMode } = await getIncognitoFilterContext(householdId);
    return filterVisibleCreditCards(active, incognitoMode);
  },

  async getById(id: string): Promise<CreditCard | undefined> {
    return safeGet<CreditCard>(creditcardsDB, id);
  },

  async create(data: Omit<CreditCard, 'id' | 'createdAt' | 'updatedAt' | 'householdId'>): Promise<CreditCard> {
    const householdId = await getHouseholdId();
    const now = new Date().toISOString();
    const id = generateId();
    const card = {
      ...data,
      id,
      householdId,
      createdAt: now,
      updatedAt: now,
    };
    const docToSave = { ...card, _id: id };
    const response = await creditcardsDB.put(docToSave);
    return { ...card, _rev: response.rev };
  },

  async update(id: string, data: Partial<CreditCard>): Promise<CreditCard> {
    const doc = await creditcardsDB.get(id) as any;
    const updated = { ...doc, ...data, updatedAt: new Date().toISOString(), _id: id, _rev: doc._rev };
    const response = await creditcardsDB.put(updated);
    return { ...updated, _rev: response.rev };
  },

  async delete(id: string): Promise<void> {
    try {
        const doc = await creditcardsDB.get(id);
        await creditcardsDB.remove(doc);
    } catch(e) {}
  },

  async archive(id: string): Promise<CreditCard> {
    return this.update(id, { isArchived: true });
  },

  async hasTransactions(id: string): Promise<boolean> {
    const result = await transactionsDB.find({
      selector: {
        accountId: { $eq: id }
      },
      limit: 1
    });
    return result.docs.length > 0;
  },

  async generateStatement(creditCardId: string): Promise<void> {
    const card = await this.getById(creditCardId);
    if (!card) throw new Error('Card not found');

    const billingDay = card.billingCycle || 1;
    const dueDay = card.paymentDueDay || 5;

    const now = new Date();
    // Default to generating for the LAST finished cycle
    // If today is 5th, and billing day is 1st, we generate for cycle ending 1st.
    // Cycle runs from Previous Month (billingDay) to This Month (billingDay - 1).
    
    // Simplification: We generate statement for the immediate past cycle.
    let cycleEndDetails = new Date();
    cycleEndDetails.setDate(billingDay - 1); // End of cycle date
    if (now.getDate() < billingDay) {
        cycleEndDetails.setMonth(cycleEndDetails.getMonth() - 1);
    }
    // ensure clear time
    cycleEndDetails.setHours(23, 59, 59, 999);

    let cycleStartDetails = new Date(cycleEndDetails);
    cycleStartDetails.setMonth(cycleStartDetails.getMonth() - 1);
    cycleStartDetails.setDate(billingDay);
    cycleStartDetails.setHours(0, 0, 0, 0);

    // Filter transactions
    const txs = await transactionService.getByAccount(creditCardId);
    
    // Calculate stats in this range
    const cycleTxs = txs.filter(t => {
        const d = new Date(t.date);
        return d >= cycleStartDetails && d <= cycleEndDetails;
    });

    const expenses = cycleTxs
        .filter(t => t.type === 'EXPENSE')
        .reduce((sum, t) => sum + t.amount, 0);
    
    const payments = cycleTxs
        .filter(t => t.type === 'INCOME')
        .reduce((sum, t) => sum + t.amount, 0);

    // Closing balance = Previous Balance? For now, let's assume sum of cycle expenses for simplicity or if we track running balance properly.
    // If we want running balance of that day:
    // Ideally we should look at previous statement closing balance + new expenses - new payments.
    // For first statement, it's just expenses - payments.
    
    // Check if statement already exists
    const existing = (card.statements || []).find(s => 
        new Date(s.cycleEnd).toDateString() === cycleEndDetails.toDateString()
    );
    if (existing) {
        // Update existing? Or skip.
        console.log('Statement already exists for this cycle.');
        return;
    }

    const previousStatement = (card.statements || [])[0]; // Assuming sorted desc
    const prevBalance = previousStatement ? previousStatement.closingBalance : 0;
    
    const closingBalance = prevBalance + expenses - payments;
    const minimumDue = Math.round(closingBalance * 0.05); // 5% min due

    // Due Date: usually X days after cycle end
    const dueDate = new Date(cycleEndDetails);
    dueDate.setDate(dueDate.getDate() + 20); // 20 day grace period

    const newStatement: any = { // Using any cast to avoid import loop for type if defined elsewhere or strict check
        id: uuidv4(),
        statementDate: new Date().toISOString(),
        cycleStart: cycleStartDetails.toISOString(),
        cycleEnd: cycleEndDetails.toISOString(),
        dueDate: dueDate.toISOString(),
        closingBalance: Math.max(0, closingBalance),
        minimumDue: Math.max(0, minimumDue),
        totalPayments: 0, // Payments made AFTER statement generation towards this bill
        status: closingBalance <= 0 ? 'PAID' : 'UNPAID'
    };

    const updatedStatements = [newStatement, ...(card.statements || [])];
    
    await this.update(creditCardId, { statements: updatedStatements });
  },

  async calculateOutstanding(creditCardId: string): Promise<number> {
    return 0; // Placeholder
  },

  async updateOutstanding(creditCardId: string): Promise<void> {
    // Placeholder
  },

  async recordPayment(id: string, amount: number): Promise<void> {
    const card = await this.getById(id);
    if (!card) throw new Error('Card not found');

    const updatedOutstanding = (card.currentOutstanding || 0) - amount;

    await this.update(id, {
        currentOutstanding: Math.max(0, updatedOutstanding)
    });
  },
};

// ============================================
// LOAN OPERATIONS
// ============================================

export const loanService = {
  async getAll(householdId: string): Promise<Loan[]> {
    const result = await loansDB.find({ selector: { householdId: { $eq: householdId } } });
    return result.docs as unknown as Loan[];
  },
  
  async getById(id: string): Promise<Loan | undefined> {
    return safeGet<Loan>(loansDB, id);
  },

  async create(data: Omit<Loan, 'id' | 'createdAt' | 'updatedAt' | 'householdId'>): Promise<Loan> {
    const householdId = await getHouseholdId();
    const now = new Date().toISOString();
    const id = generateId();
    
    const repaymentMode = data.repaymentMode ?? 'EMI';
    const ledgerMode = isLedgerMode(repaymentMode);

    // Calculate EMI if not provided (EMI mode only)
    let emiAmount = ledgerMode ? undefined : data.emiAmount;
    if (!ledgerMode && !emiAmount && data.principal && data.tenureMonths) {
        emiAmount = calculateEmi(data.principal, data.interestRate || 0, data.tenureMonths);
    }

    // Calculate outstanding principal if initial EMIs are paid
    let outstandingPrincipal = data.outstandingPrincipal ?? data.principal;
    if (!ledgerMode && data.initialPaidEmis && data.initialPaidEmis > 0 && emiAmount) {
        let balance = data.principal;
        const r = data.interestRate / 12 / 100;
        
        for (let i = 0; i < data.initialPaidEmis; i++) {
            const interest = balance * r;
            const principalComponent = emiAmount - interest;
            balance -= principalComponent;
        }
        outstandingPrincipal = Math.max(0, round2(balance));
    }

    const startDate = typeof data.startDate === 'string' ? data.startDate : (data.startDate as any) instanceof Date ? (data.startDate as any).toISOString() : undefined;

    const loan: Loan = {
       ...data,
       id,
       householdId,
       repaymentMode,
       outstandingPrincipal: ledgerMode ? data.principal : outstandingPrincipal,
       status: data.status ?? 'ACTIVE',
       emiAmount,
       initialPaidEmis: ledgerMode ? 0 : data.initialPaidEmis,
       maturityDate: ledgerMode && startDate ? addMonths(startDate, data.tenureMonths).toISOString() : data.maturityDate,
       payments: data.payments ?? [],
       createdAt: now,
       updatedAt: now,
       startDate: startDate as string,
    };
    const docToSave = { ...loan, _id: id };
    const response = await loansDB.put(docToSave);
    return { ...loan, _rev: response.rev };
  },


  async update(id: string, data: Partial<Loan>): Promise<Loan> {
     const doc = await loansDB.get(id) as any;
     
     const patchData = { 
         ...data, 
         updatedAt: new Date().toISOString() 
     };
     if (patchData.startDate && (patchData.startDate as any) instanceof Date) {
        patchData.startDate = (patchData.startDate as any).toISOString();
     }
     
     const updated = { ...doc, ...patchData, _id: id, _rev: doc._rev };
     const response = await loansDB.put(updated);
     return { ...updated, _rev: response.rev };
  },

  async delete(id: string): Promise<void> {
    try { await loansDB.remove(await loansDB.get(id)); } catch(e) {}
  },
  
  calculateEMI(principal: number, annualRate: number, tenureMonths: number): number {
    return calculateEmi(principal, annualRate, tenureMonths);
  },

  /** Appends a ledger entry and recomputes the loan balance/status from it. */
  async _applyEntry(
    loan: Loan,
    entry: Omit<LoanPayment, 'id'>,
    extra: Partial<Loan> = {}
  ): Promise<Loan> {
    const payments = [...(loan.payments || []), { ...entry, id: generateId() }];
    const next: Loan = { ...loan, ...extra, payments };

    let outstanding = round2(Math.max(0, loan.outstandingPrincipal - entry.principalPaid));
    let closed = outstanding <= 0.005;
    if (isLedgerMode(loan.repaymentMode)) {
      const pos = computeLedgerPosition(next, entry.date);
      outstanding = pos.principal;
      closed = pos.principal <= 0.005 && pos.accruedInterest <= 0.005;
    }

    const patch: Partial<Loan> = {
      ...extra,
      payments,
      outstandingPrincipal: closed ? 0 : outstanding,
      status: closed ? 'CLOSED' : loan.status || 'ACTIVE',
    };
    if (closed && loan.goldDetails) {
      patch.goldDetails = { ...(extra.goldDetails || loan.goldDetails), pledgeStatus: 'RELEASED' };
    }
    return this.update(loan.id, patch);
  },

  _assertNotBackdated(loan: Loan, date: string) {
    const last = (loan.payments || []).reduce((max, p) => Math.max(max, toDayNumber(p.date)), toDayNumber(loan.startDate));
    if (toDayNumber(date) < last) {
      throw new Error('Date cannot be earlier than the last recorded entry for this loan');
    }
  },

  /**
   * Records a regular payment. EMI loans split it into interest + principal and count one EMI;
   * ledger loans (bullet / yearly interest / overdraft) clear accrued interest first, then principal.
   */
  async recordPayment(
    id: string,
    amount: number,
    options: { date?: string; note?: string } = {}
  ): Promise<Loan> {
    const loan = await this.getById(id);
    if (!loan) throw new Error('Loan not found');
    if (!(amount > 0)) throw new Error('Payment amount must be greater than zero');

    const date = options.date || new Date().toISOString();
    this._assertNotBackdated(loan, date);

    if (isLedgerMode(loan.repaymentMode)) {
      const alloc = allocateLedgerPayment(loan, amount, date);
      if (alloc.applied <= 0) throw new Error('Nothing is due on this loan for the selected date');
      return this._applyEntry(loan, {
        date, kind: 'PAYMENT', amount: alloc.applied,
        principalPaid: alloc.principal, interestPaid: alloc.interest, note: options.note,
      });
    }

    const alloc = allocateEmiPayment(loan.outstandingPrincipal || 0, loan.interestRate, amount);
    // Absorb sub-rupee rounding residue so the final EMI closes the loan
    if (loan.outstandingPrincipal - alloc.principal < 1) alloc.principal = loan.outstandingPrincipal;
    return this._applyEntry(
      loan,
      {
        date, kind: 'EMI', amount: round2(alloc.interest + alloc.principal),
        principalPaid: alloc.principal, interestPaid: alloc.interest, note: options.note,
      },
      { paidEmis: (loan.paidEmis || 0) + 1 }
    );
  },

  /** Pays only principal. For EMI loans the strategy decides whether the tenure or the EMI shrinks. */
  async prepay(
    id: string,
    amount: number,
    options: { date?: string; strategy?: 'REDUCE_TENURE' | 'REDUCE_EMI' } = {}
  ): Promise<Loan> {
    const loan = await this.getById(id);
    if (!loan) throw new Error('Loan not found');
    if (isLedgerMode(loan.repaymentMode)) return this.recordPayment(id, amount, { date: options.date });

    const date = options.date || new Date().toISOString();
    this._assertNotBackdated(loan, date);
    const principal = round2(Math.min(amount, loan.outstandingPrincipal));
    if (!(principal > 0)) throw new Error('Prepayment amount must be greater than zero');

    const remainingBalance = loan.outstandingPrincipal - principal;
    const extra: Partial<Loan> = {};
    if (options.strategy === 'REDUCE_EMI' && remainingBalance > 0) {
      const months = remainingEmiMonths(loan);
      if (months > 0) extra.emiAmount = calculateEmi(remainingBalance, loan.interestRate, months);
    }
    return this._applyEntry(
      loan,
      { date, kind: 'PREPAYMENT', amount: principal, principalPaid: principal, interestPaid: 0 },
      extra
    );
  },

  /** Overdraft gold loans: draw more cash against the sanctioned limit. */
  async draw(id: string, amount: number, date: string = new Date().toISOString()): Promise<Loan> {
    const loan = await this.getById(id);
    if (!loan) throw new Error('Loan not found');
    if (loan.repaymentMode !== 'OVERDRAFT') throw new Error('Only overdraft loans allow additional draws');
    if (!(amount > 0)) throw new Error('Draw amount must be greater than zero');
    this._assertNotBackdated(loan, date);

    const limit = loan.goldDetails?.overdraftLimit ?? Infinity;
    const pos = computeLedgerPosition(loan, date);
    if (pos.principal + amount > limit) throw new Error('Draw exceeds the sanctioned overdraft limit');
    if (loan.goldDetails) {
      const goldValue = calculateGoldValue(loan.goldDetails.items, loan.goldDetails.ratePerGram24K);
      if (calculateLtvPercent(pos.totalDue + amount, goldValue) > loan.goldDetails.ltvCapPercent) {
        throw new Error('Draw would push the LTV above the lender cap for the gold currently pledged');
      }
    }

    return this._applyEntry(loan, { date, kind: 'DRAW', amount, principalPaid: -amount, interestPaid: 0 });
  },

  /** Stores a new gold rate (INR/gram, 24K) and keeps the history. */
  async updateGoldRate(id: string, ratePerGram24K: number, date: string = new Date().toISOString()): Promise<Loan> {
    const loan = await this.getById(id);
    if (!loan?.goldDetails) throw new Error('Gold loan not found');
    if (!(ratePerGram24K > 0)) throw new Error('Gold rate must be greater than zero');
    const gold = loan.goldDetails;
    return this.update(id, {
      goldDetails: {
        ...gold,
        ratePerGram24K,
        rateUpdatedAt: date,
        rateHistory: [...(gold.rateHistory || []), { date, ratePerGram24K }].slice(-60),
      },
    });
  },

  /** Returns pledged items to the borrower; blocked if the remaining gold would breach the LTV cap. */
  async releaseItems(id: string, itemIds: string[]): Promise<Loan> {
    const loan = await this.getById(id);
    if (!loan?.goldDetails) throw new Error('Gold loan not found');
    const gold = loan.goldDetails;
    const items = gold.items.map(i => (itemIds.includes(i.id) ? { ...i, released: true } : i));

    const remainingValue = calculateGoldValue(items, gold.ratePerGram24K);
    const pos = isLedgerMode(loan.repaymentMode)
      ? computeLedgerPosition(loan, new Date()).totalDue
      : loan.outstandingPrincipal;
    if (items.some(i => !i.released) && calculateLtvPercent(pos, remainingValue) > gold.ltvCapPercent) {
      throw new Error('Releasing these items would push the LTV above the lender cap. Repay part of the loan first.');
    }

    const allReleased = items.every(i => i.released);
    return this.update(id, {
      goldDetails: { ...gold, items, pledgeStatus: allReleased ? 'RELEASED' : 'PART_RELEASED' },
    });
  },
};

// ============================================
// RECURRING / SUBSCRIPTION OPERATIONS
// ============================================
import { recurringDB } from './pouchdb';
import { RecurringTransaction } from './db-types';
import { events, EVENTS } from './events';
import {
  advanceDueDate,
  calendarDaysBetween,
  getEffectiveReminderDays,
  getEffectiveStatus,
  isLiveStatus,
} from './subscription-engine';

export const recurringService = {
  async getAll(householdId: string): Promise<RecurringTransaction[]> {
    const result = await recurringDB.find({
      selector: { householdId: { $eq: householdId } },
    });
    return result.docs as unknown as RecurringTransaction[];
  },

  async getAllActive(
    householdId: string,
    options?: { includeIncognito?: boolean },
  ): Promise<RecurringTransaction[]> {
    const result = await recurringDB.find({
      selector: { householdId: { $eq: householdId } },
    });
    const active = (result.docs as unknown as RecurringTransaction[]).filter((item) =>
      isLiveStatus(getEffectiveStatus(item)),
    );
    if (options?.includeIncognito) return active;
    const { incognitoMode, incognitoIds } = await getIncognitoFilterContext(householdId);
    return filterVisibleRecurring(active, incognitoIds, incognitoMode);
  },

  async getUpcoming(
    householdId: string,
    daysAhead: number = 30,
    options?: { includeIncognito?: boolean; includeOverdue?: boolean },
  ): Promise<RecurringTransaction[]> {
    const includeOverdue = options?.includeOverdue ?? true;
    const [allActive, settings] = await Promise.all([
      this.getAllActive(householdId, options),
      householdSettingsService.get(householdId),
    ]);

    const now = new Date();
    return allActive
      .filter((r) => {
        const status = getEffectiveStatus(r);
        const targetIso =
          status === 'TRIAL' && r.trialEndsAt ? r.trialEndsAt : r.nextDueDate;
        const d = new Date(targetIso);
        if (Number.isNaN(d.getTime())) return false;
        const days = calendarDaysBetween(now, d);
        const reminderWindow = Math.max(
          daysAhead,
          getEffectiveReminderDays(r, settings?.subscriptions),
        );
        if (days < 0) return includeOverdue;
        return days <= reminderWindow;
      })
      .sort(
        (a, b) =>
          new Date(a.nextDueDate).getTime() - new Date(b.nextDueDate).getTime(),
      );
  },

  async create(
    data: Omit<RecurringTransaction, 'id' | 'createdAt' | 'updatedAt' | 'householdId'>,
  ): Promise<RecurringTransaction> {
    const householdId = await getHouseholdId();
    const now = new Date().toISOString();
    const id = generateId();
    const anchorDay =
      data.billingAnchorDay ??
      (() => {
        const d = new Date(data.nextDueDate || data.startDate || now);
        return Number.isNaN(d.getTime()) ? new Date().getDate() : d.getDate();
      })();

    const recurring: RecurringTransaction = {
      ...data,
      id,
      householdId,
      billingAnchorDay: anchorDay,
      status: data.status ?? 'ACTIVE',
      priceHistory:
        data.priceHistory && data.priceHistory.length > 0
          ? data.priceHistory
          : [{ date: now, amount: data.amount, note: 'Initial amount' }],
      createdAt: now,
      updatedAt: now,
    };
    const docToSave = { ...recurring, _id: id };
    const response = await recurringDB.put(docToSave);
    events.emit(EVENTS.RECURRING_CHANGED);
    return { ...recurring, _rev: response.rev };
  },

  async update(
    id: string,
    data: Partial<RecurringTransaction>,
  ): Promise<RecurringTransaction> {
    const doc = (await recurringDB.get(id)) as any;
    const now = new Date().toISOString();
    let priceHistory = data.priceHistory ?? doc.priceHistory;
    if (
      typeof data.amount === 'number' &&
      data.amount !== doc.amount &&
      !data.priceHistory
    ) {
      const existing = Array.isArray(doc.priceHistory)
        ? doc.priceHistory
        : [{ date: doc.createdAt || now, amount: doc.amount, note: 'Initial amount' }];
      priceHistory = [
        ...existing,
        { date: now, amount: data.amount, note: 'Plan amount updated' },
      ];
    }

    const updated = {
      ...doc,
      ...data,
      priceHistory,
      updatedAt: now,
      _id: id,
      _rev: doc._rev,
    };
    const response = await recurringDB.put(updated);
    events.emit(EVENTS.RECURRING_CHANGED);
    return { ...updated, _rev: response.rev };
  },

  async delete(id: string): Promise<void> {
    try {
      await recurringDB.remove(await recurringDB.get(id));
      events.emit(EVENTS.RECURRING_CHANGED);
    } catch (e) {}
  },

  // Mark as Paid: Create actual transaction and advance next due date without drift
  async processPayment(
    id: string,
    accountId: string,
    actualDate: string = new Date().toISOString(),
    options?: { amount?: number; note?: string },
  ): Promise<RecurringTransaction> {
    const recurring = (await recurringDB.get(id)) as unknown as RecurringTransaction;
    if (!recurring) throw new Error('Recurring item not found');

    const paidAmount =
      typeof options?.amount === 'number' && options.amount > 0
        ? options.amount
        : recurring.amount;
    const targetAccountId = accountId || recurring.accountId || '';

    const createdTx = await transactionService.create({
      amount: paidAmount,
      type: recurring.type,
      description: options?.note?.trim()
        ? `${recurring.name} · ${options.note.trim()}`
        : `Subscription: ${recurring.name}`,
      date: actualDate,
      categoryId: recurring.categoryId,
      subCategoryId: recurring.subCategoryId,
      accountId: targetAccountId,
      tags: ['subscription'],
    } as any);

    const anchorDay =
      recurring.billingAnchorDay ?? new Date(recurring.nextDueDate).getDate();
    const nextDue = advanceDueDate(
      recurring.nextDueDate,
      recurring.frequency,
      anchorDay,
      recurring.customIntervalDays,
    );

    const linkedTxIds = Array.from(
      new Set([...(recurring.linkedTxIds || []), createdTx.id]),
    );

    let priceHistory = recurring.priceHistory;
    if (paidAmount !== recurring.amount) {
      const base = Array.isArray(recurring.priceHistory)
        ? recurring.priceHistory
        : [{ date: recurring.createdAt || actualDate, amount: recurring.amount, note: 'Initial amount' }];
      priceHistory = [
        ...base,
        { date: actualDate, amount: paidAmount, note: 'Paid different amount' },
      ];
    }

    return this.update(id, {
      status: recurring.status === 'TRIAL' ? 'ACTIVE' : recurring.status ?? 'ACTIVE',
      lastPaidDate: actualDate,
      lastPaidAmount: paidAmount,
      nextDueDate: nextDue.toISOString(),
      billingAnchorDay: anchorDay,
      snoozedUntil: undefined,
      linkedTxIds,
      priceHistory,
    });
  },
};


// ============================================
// BUDGET OPERATIONS
// ============================================

export const budgetService = {
  async getAll(householdId: string): Promise<Budget[]> {
     const result = await budgetsDB.find({ selector: { householdId: { $eq: householdId } } });
     return result.docs as unknown as Budget[];
  },

  async getById(id: string): Promise<Budget | undefined> {
    return safeGet<Budget>(budgetsDB, id);
  },

  async create(data: Omit<Budget, 'id' | 'createdAt' | 'updatedAt' | 'householdId'>): Promise<Budget> {
    const householdId = await getHouseholdId();
    const now = new Date().toISOString();
    const id = generateId();
    const budget: Budget = {
      ...data,
      planItems: data.planItems as any[],
      id,
      householdId,
      createdAt: now,
      updatedAt: now,
    };
    const docToSave = { ...budget, _id: id };
    const response = await budgetsDB.put(docToSave);
    return { ...budget, _rev: response.rev };
  },

  async update(id: string, data: Partial<Budget>): Promise<Budget> {
    const doc = await budgetsDB.get(id) as any;
    const updated = { 
        ...doc,
        ...data, 
        planItems: data.planItems as any[] || doc.planItems,
        updatedAt: new Date().toISOString(),
        _id: id,
        _rev: doc._rev
    };
    const response = await budgetsDB.put(updated);
    return { ...updated, _rev: response.rev };
  },

  async delete(id: string): Promise<void> {
     try { await budgetsDB.remove(await budgetsDB.get(id)); } catch(e) {}
  },

  async getActiveEventBudgets(): Promise<Budget[]> {
      const result = await budgetsDB.find({
          selector: {
              budgetMode: { $eq: 'EVENT' },
              status: { $eq: 'ACTIVE' }
          }
      });
      return result.docs as unknown as Budget[];
  },

  // ── Envelope Strategy Methods ────────────────────────────────────────────

  /** Appends a new envelope-to-envelope transfer to the budget document. */
  async addEnvelopeTransfer(
    budgetId: string,
    transfer: Omit<EnvelopeTransfer, 'id'>,
  ): Promise<EnvelopeTransfer> {
    const doc = await budgetsDB.get(budgetId) as any;
    const newTransfer: EnvelopeTransfer = { ...transfer, id: generateId() };
    const updated = {
      ...doc,
      envelopeTransfers: [...(doc.envelopeTransfers ?? []), newTransfer],
      updatedAt: new Date().toISOString(),
    };
    await budgetsDB.put(updated);
    return newTransfer;
  },

  /** Removes an envelope transfer by id. */
  async removeEnvelopeTransfer(budgetId: string, transferId: string): Promise<void> {
    const doc = await budgetsDB.get(budgetId) as any;
    const updated = {
      ...doc,
      envelopeTransfers: (doc.envelopeTransfers ?? []).filter((t: EnvelopeTransfer) => t.id !== transferId),
      updatedAt: new Date().toISOString(),
    };
    await budgetsDB.put(updated);
  },

  /**
   * Computes rollover amounts from the just-finished period and persists the
   * updated envelopeConfig so the next period starts with correct rollover balances.
   *
   * @param budgetId  - target budget
   * @param transactions - all transactions for the household (pre-fetched by caller)
   * @param categories   - all categories (pre-fetched by caller)
   * @param viewDate     - any date inside the period that is rolling over
   */
  async applyPeriodRollover(
    budgetId: string,
    transactions: any[],
    categories: any[],
    viewDate: Date,
  ): Promise<Budget> {
    const budget = await this.getById(budgetId);
    if (!budget) throw new Error('Budget not found');
    if (!budget.envelopeConfig || budget.envelopeConfig.length === 0) {
      throw new Error('No envelope config to roll over');
    }
    const { start, end } = getBudgetPeriodWindow(budget, viewDate);
    const periodState: EnvelopeState[] = calculateEnvelopeState(
      budget,
      transactions,
      categories,
      start,
      end,
    );
    const updatedConfig = applyRollover(budget.envelopeConfig, periodState);
    return this.update(budgetId, { envelopeConfig: updatedConfig });
  },
};

// ============================================
// HOUSEHOLD/USER CONTEXT
// ============================================

// Mutable state to store the current household ID
// This must be set by the application (e.g. via AuthContext/LocalFirstContext) before using services
let currentHouseholdId: string | null = null;
let currentUser: { id: string, name: string, color?: string } | null = null;

export const setHouseholdId = (id: string | null) => {
    currentHouseholdId = id;
};

export const setCurrentUser = (user: { id: string, name: string, color?: string } | null) => {
    currentUser = user;
};

export const getHouseholdId = async (): Promise<string> => {
    if (!currentHouseholdId) {
        // Fallback for dev or uninitialized state? 
        // Ideally we should throw, but to prevent crash during initial render before auth:
        console.warn('getHouseholdId called but no householdId set. Defaulting to temporary ID.');
        return 'household_1';
        // throw new Error('Household ID not set. Ensure user is logged in and context is initialized.');
    }
    return currentHouseholdId;
};

export const getCurrentUser = () => currentUser;

// ============================================
// HOUSEHOLD OPERATIONS
// ============================================

export const householdService = {
  // Current logic for owner: store household meta-data in accountsDB or a specific household meta-doc?
  // Since we don't have a dedicated "meta" DB, we can store it in 'accountsDB' with a special ID or type,
  // OR we can make a dedicated single-doc in local storage?
  // Better: Use a specialized doc in PouchDB with id 'household_metadata'.
  
  async getCurrent(): Promise<Household | null> {
      try {
          // We check the accountsDB for a special doc
          const doc = await accountsDB.get('household_metadata');
          return doc as unknown as Household;
      } catch (e: any) {
          if (e.status === 404) return null;
          throw e;
      }
  },

  async create(name: string, owner: { id: string, name: string, email: string }): Promise<Household> {
     const householdId = await getHouseholdId(); // Usually 'household_1' locally
     // In a real multi-user offline-first app, the ID should be unique globally (UUID)
     // But we are sticking to the existing pattern.
     
     const now = new Date().toISOString();
     const household: Household = {
         id: householdId,
         name,
         ownerId: owner.id,
         inviteCode: 'INV-' + uuidv4().substring(0, 8).toUpperCase(), // Generate a unique code
         members: [{
             userId: owner.id,
             name: owner.name,
             email: owner.email,
             role: 'OWNER',
             joinedAt: now
         }],
         createdAt: now,
         updatedAt: now,
         _id: 'household_metadata' // Fixed ID for easy retrieval
     };

     await accountsDB.put(household); // Storing in accountsDB for simplicity of syncing
     return household;
  },

  async update(data: Partial<Household>) {
      const current = await this.getCurrent();
      if (!current) throw new Error("No household found");
      
      const updated = {
          ...current,
          ...data,
          updatedAt: new Date().toISOString()
      };
      await accountsDB.put(updated);
      return updated;
  },
  
  // For Guests: They join by setting their processing context. 
  // Real joining logic happens via joining the shared DB sync.
  // This function is mainly for UI feedback or "persisting" the join state locally.
  async mockJoin(code: string) {
       // Ideally we verify this code against a server or we just try to sync the DB with that code alias?
       // For this implementation, we assume the code IS the household ALIAS or we map it.
       // Let's assume Invite Code is just for show, and we need the Household ID.
       return true;
  }
};

// ============================================
// SHARED DATA PUBLISHING (OWNER SIDE)
// ============================================

export const sharedDataService = {
    // OWNER calls this to publish snapshots
    async publishSnapshot(householdId: string) {
        // 1. Get Current Month Transactions
        const now = new Date();
        const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
        const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59);

        const transactions = await transactionService.getByDateRange(householdId, startOfMonth, endOfMonth);
        
        // 2. Get Current Balances
        const accounts = await accountService.getAllActive(householdId);
        const creditCards = await creditCardService.getAllActive(householdId);

        // 3. Build desired snapshot docs
        const categories = await categoryService.getAll(householdId);
        const catMap = new Map(categories.map(c => [c.id, c.name]));

        // Combine accounts and credit cards for the map
        const accountMap = new Map();
        accounts.forEach(a => accountMap.set(a.id, a.name));
        creditCards.forEach(c => accountMap.set(c.id, c.name));

        const desiredDocs = new Map<string, any>();

        // Add Transactions
        transactions.forEach(t => {
            const categoryName = t.isSplit && t.splits?.length
                ? getSplitPreviewLabel(t.splits, categories, 2)
                : catMap.get(t.categoryId || '') || 'Uncategorized';
            const sharedTx: SharedTransaction = {
                id: t.id,
                date: t.date,
                amount: t.amount,
                type: t.type,
                categoryName,
                description: t.description || '',
                accountName: accountMap.get(t.accountId) || 'Unknown Account',
                user: 'Owner' // TODO: mapped user name
            };
            desiredDocs.set(`tx_${t.id}`, { ...sharedTx, _id: `tx_${t.id}`, docType: 'TRANSACTION' });
        });

        // Add Balances
        accounts.forEach(a => {
            const sharedBal: SharedAccountBalance = {
                id: a.id,
                name: a.name,
                type: a.type,
                balance: a.balance || 0,
                currency: a.currency
            };
            desiredDocs.set(`bal_${a.id}`, { ...sharedBal, _id: `bal_${a.id}`, docType: 'BALANCE' });
        });

        // Add Credit Cards
        creditCards.forEach(cc => {
            const sharedBal: SharedAccountBalance = {
                id: cc.id,
                name: cc.name,
                type: 'Credit Card',
                balance: -(cc.currentOutstanding || 0), // Negative for liability
                currency: 'INR' // Default for now
            };
            desiredDocs.set(`bal_${cc.id}`, { ...sharedBal, _id: `bal_${cc.id}`, docType: 'BALANCE' });
        });

        // 4. Diff against existing non-design docs to avoid unnecessary tombstones/conflicts
        const allShared = await sharedDB.allDocs({ include_docs: true });
        const existingDocs = new Map<string, any>();
        for (const row of allShared.rows) {
            if (!row.id.startsWith('_design/') && row.doc) {
                existingDocs.set(row.id, row.doc);
            }
        }

        const batch: any[] = [];

        // Delete docs no longer present
        for (const [id, existing] of existingDocs.entries()) {
            if (!desiredDocs.has(id)) {
                batch.push({
                    _id: id,
                    _rev: existing._rev,
                    _deleted: true
                });
            }
        }

        // Insert new or update changed docs (skip unchanged docs to keep rev churn minimal)
        const stripMeta = (doc: any) => {
            const { _rev, ...rest } = doc;
            return JSON.stringify(rest);
        };

        for (const [id, nextDoc] of desiredDocs.entries()) {
            const existing = existingDocs.get(id);
            if (!existing) {
                batch.push(nextDoc);
            } else if (stripMeta(existing) !== stripMeta(nextDoc)) {
                batch.push({ ...nextDoc, _rev: existing._rev });
            }
        }

        if (batch.length > 0) {
            await sharedDB.bulkDocs(batch);
            console.log(`Published ${batch.length} shared snapshot changes (${desiredDocs.size} total items).`);
        }
    },

    // GUEST calls this to read data
    async getSharedTransactions(): Promise<SharedTransaction[]> {
        const result = await sharedDB.find({
            selector: { docType: 'TRANSACTION' }
        });
        // Sort by date desc
        return (result.docs as any[]).sort((a,b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    },

    async getSharedBalances(): Promise<SharedAccountBalance[]> {
        const result = await sharedDB.find({
            selector: { docType: 'BALANCE' }
        });
        return result.docs as any[];
    }
};

// ============================================
// HOUSEHOLD SETTINGS SERVICE
// ============================================

/**
 * Manages the single HouseholdSettings document per household.
 * Stored in settingsDB with _id = `settings_<householdId>`.
 *
 * All RECURRING budget period windows read from this document to determine
 * whether to use calendar-month or salary-cycle windows.
 */
export const householdSettingsService = {
  _docId(householdId: string) {
    return `settings_${householdId}`;
  },

  async get(householdId: string): Promise<HouseholdSettings | null> {
    try {
      const doc = await settingsDB.get(this._docId(householdId));
      return doc as unknown as HouseholdSettings;
    } catch (e: any) {
      if (e.status === 404) return null;
      throw e;
    }
  },

  async upsert(
    householdId: string,
    patch: Partial<SalaryCycleSettings> & {
      incognitoMode?: boolean;
      pantry?: PantrySettings;
      subscriptions?: SubscriptionSettings;
    },
  ): Promise<HouseholdSettings> {
    const docId = this._docId(householdId);
    const now = new Date().toISOString();

    // Fetch existing doc so we can reuse _rev (required for PouchDB updates)
    let existing: HouseholdSettings | null = null;
    try {
      existing = (await settingsDB.get(docId)) as unknown as HouseholdSettings;
    } catch (e: any) {
      if (e.status !== 404) throw e;
    }

    const updated: HouseholdSettings = {
      id: docId,
      householdId,
      salaryCycle: {
        cycleType: patch.cycleType ?? existing?.salaryCycle?.cycleType ?? 'CALENDAR',
      },
      incognitoMode: patch.incognitoMode ?? existing?.incognitoMode ?? false,
      incomeSourceRules: existing?.incomeSourceRules ?? [],
      ...(patch.pantry || existing?.pantry ? { pantry: patch.pantry ?? existing?.pantry } : {}),
      ...(patch.subscriptions || existing?.subscriptions
        ? { subscriptions: patch.subscriptions ?? existing?.subscriptions }
        : {}),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      _id: docId,
      ...(existing?._rev ? { _rev: existing._rev } : {}),
    };

    await settingsDB.put(updated as any);
    return updated;
  },
};

/**
 * Loads the current incognito visibility context for a household.
 * When Incognito Mode is enabled, returns an empty ID set to skip filtering.
 */
export async function getIncognitoFilterContext(
  householdId: string,
): Promise<IncognitoFilterContext> {
  const settings = await householdSettingsService.get(householdId);
  const incognitoMode = Boolean(settings?.incognitoMode);
  if (incognitoMode) {
    return { incognitoMode: true, incognitoIds: new Set<string>() };
  }
  const [accounts, creditCards] = await Promise.all([
    accountService.getAll(householdId),
    creditCardService.getAll(householdId),
  ]);
  return {
    incognitoMode: false,
    incognitoIds: getIncognitoIds(accounts, creditCards),
  };
}

