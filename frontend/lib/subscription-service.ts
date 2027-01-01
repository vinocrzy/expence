/**
 * subscription-service.ts
 *
 * High-level lifecycle, reconciliation, settings, and opt-in browser alert
 * helpers layered cleanly on top of `recurringService` (PouchDB `recurringDB`).
 */

import type {
  RecurringTransaction,
  SubscriptionSettings,
  Transaction,
} from './db-types';
import {
  getHouseholdId,
  getIncognitoFilterContext,
  householdSettingsService,
  recurringService,
} from './localdb-services';
import { filterVisibleRecurring } from './incognito';
import { events, EVENTS } from './events';
import {
  advanceDueDate,
  getActionableAlerts,
  toLocalDateKey,
  type RenewalAlert,
} from './subscription-engine';

export const subscriptionService = {
  async getAll(
    householdId: string,
    options?: { includeIncognito?: boolean },
  ): Promise<RecurringTransaction[]> {
    const all = await recurringService.getAll(householdId);
    if (options?.includeIncognito) return all;
    const { incognitoMode, incognitoIds } = await getIncognitoFilterContext(householdId);
    return filterVisibleRecurring(all, incognitoIds, incognitoMode);
  },

  async create(
    data: Omit<RecurringTransaction, 'id' | 'createdAt' | 'updatedAt' | 'householdId'>,
  ): Promise<RecurringTransaction> {
    return recurringService.create(data);
  },

  async update(
    id: string,
    data: Partial<RecurringTransaction>,
  ): Promise<RecurringTransaction> {
    return recurringService.update(id, data);
  },

  async delete(id: string): Promise<void> {
    return recurringService.delete(id);
  },

  async markPaid(
    id: string,
    payload: { accountId: string; amount?: number; date?: string; note?: string },
  ): Promise<RecurringTransaction> {
    return recurringService.processPayment(
      id,
      payload.accountId,
      payload.date || new Date().toISOString(),
      { amount: payload.amount, note: payload.note },
    );
  },

  /** Reconciles an already-recorded auto-pay transaction without creating a duplicate. */
  async linkExistingTransaction(
    item: RecurringTransaction,
    tx: Transaction,
  ): Promise<RecurringTransaction> {
    const anchorDay =
      item.billingAnchorDay ?? new Date(item.nextDueDate).getDate();
    const nextDue = advanceDueDate(
      item.nextDueDate,
      item.frequency,
      anchorDay,
      item.customIntervalDays,
    );
    const linkedTxIds = Array.from(new Set([...(item.linkedTxIds || []), tx.id]));

    return recurringService.update(item.id, {
      status: item.status === 'TRIAL' ? 'ACTIVE' : item.status ?? 'ACTIVE',
      lastPaidDate: tx.date,
      lastPaidAmount: tx.amount,
      nextDueDate: nextDue.toISOString(),
      billingAnchorDay: anchorDay,
      snoozedUntil: undefined,
      linkedTxIds,
    });
  },

  async pause(id: string): Promise<RecurringTransaction> {
    return recurringService.update(id, {
      status: 'PAUSED',
      pausedAt: new Date().toISOString(),
    });
  },

  async resume(id: string): Promise<RecurringTransaction> {
    return recurringService.update(id, {
      status: 'ACTIVE',
      pausedAt: undefined,
      cancelledAt: undefined,
    });
  },

  async cancel(id: string): Promise<RecurringTransaction> {
    return recurringService.update(id, {
      status: 'CANCELLED',
      cancelledAt: new Date().toISOString(),
      snoozedUntil: undefined,
    });
  },

  async convertTrialToActive(id: string): Promise<RecurringTransaction> {
    return recurringService.update(id, {
      status: 'ACTIVE',
      trialEndsAt: undefined,
    });
  },

  async snoozeAlert(id: string, days: number = 2): Promise<RecurringTransaction> {
    const target = new Date();
    target.setDate(target.getDate() + Math.max(1, days));
    return recurringService.update(id, {
      snoozedUntil: target.toISOString(),
    });
  },

  async clearSnooze(id: string): Promise<RecurringTransaction> {
    return recurringService.update(id, {
      snoozedUntil: undefined,
    });
  },

  async updateSettings(patch: Partial<SubscriptionSettings>): Promise<SubscriptionSettings> {
    const householdId = await getHouseholdId();
    const existing = await householdSettingsService.get(householdId);
    const merged: SubscriptionSettings = {
      ...(existing?.subscriptions || {}),
      ...patch,
    };
    await householdSettingsService.upsert(householdId, { subscriptions: merged });
    events.emit(EVENTS.SETTINGS_CHANGED);
    return merged;
  },

  /**
   * Sends a single daily browser notification digest when opted in and there
   * are actionable renewal/trial/overdue alerts. Deduplicated via settingsDB.
   */
  async maybeSendBrowserDigest(
    items: RecurringTransaction[],
    settings?: SubscriptionSettings,
  ): Promise<boolean> {
    if (typeof window === 'undefined' || !('Notification' in window)) return false;
    if (!settings?.browserNotifications) return false;
    if (Notification.permission !== 'granted') return false;

    const todayKey = toLocalDateKey(new Date());
    if (settings.lastAlertDigestDate === todayKey) return false;

    const actionable: RenewalAlert[] = getActionableAlerts(items, new Date(), settings);
    if (actionable.length === 0) return false;

    const top = actionable.slice(0, 3);
    const summaryBody = top
      .map((a) => `${a.item.name} (₹${Math.round(a.effectiveAmount).toLocaleString('en-IN')}) — ${a.message}`)
      .join('\n');
    const title =
      actionable.length === 1
        ? `Renewal Alert: ${top[0].item.name}`
        : `${actionable.length} subscription alerts`;

    try {
      new Notification(title, {
        body: summaryBody,
        tag: `pockettogether-sub-digest-${todayKey}`,
      });
      await this.updateSettings({ lastAlertDigestDate: todayKey });
      return true;
    } catch {
      return false;
    }
  },
};
