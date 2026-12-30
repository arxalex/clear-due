import { isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import {
  AppAlert,
  CreditItem,
  LocalBackupPayload,
  NotificationSettings,
  TransactionRecord,
} from '../models/credit';
import { ExchangeRates } from './exchange-rates';
import { I18n } from './i18n';
import {
  applyCardTransaction,
  applyCustomPaymentToCredit,
  applyPaymentToCredit,
  buildScheduledPayments,
  computeCardDebt,
  computeSummary,
  DEFAULT_NOTIFICATION_SETTINGS,
  generateAlerts,
  getCardAvailableBalance,
  getCurrentMonthActivity,
  inferSpendMonthForDueDate,
  reconcileCardBalance,
  removeCardBillingCycle as removeCardBillingCycleMath,
  toIsoDate,
  upsertCardBillingCycle as upsertCardBillingCycleMath,
} from '../utils/credit-math';

const STORAGE_KEY = 'cleardue_local_store_v2';

interface PersistedState {
  credits: CreditItem[];
  transactions: TransactionRecord[];
  settings: NotificationSettings;
  readAlertIds: string[];
}

@Injectable({ providedIn: 'root' })
export class CreditStore {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly isBrowser = isPlatformBrowser(this.platformId);
  private readonly i18n = inject(I18n);
  private readonly fx = inject(ExchangeRates);

  readonly todayIso = signal<string>(toIsoDate(new Date()));
  readonly credits = signal<CreditItem[]>([]);
  readonly transactions = signal<TransactionRecord[]>([]);
  readonly settings = signal<NotificationSettings>({ ...DEFAULT_NOTIFICATION_SETTINGS });
  readonly readAlertIds = signal<string[]>([]);
  readonly customAlerts = signal<AppAlert[]>([]);

  readonly summary = computed(() =>
    computeSummary(
      this.credits(),
      this.transactions(),
      this.todayIso(),
      this.settings().leadDays,
      this.i18n.currency(),
      this.fx.rates(),
    ),
  );

  readonly scheduledPayments = computed(() =>
    buildScheduledPayments(this.credits(), this.todayIso(), this.settings().leadDays),
  );

  readonly currentMonthActivity = computed(() =>
    getCurrentMonthActivity(this.credits(), this.todayIso(), this.settings().leadDays),
  );

  readonly creditCards = computed(() =>
    this.credits().filter((c) => c.type === 'credit_card'),
  );

  readonly alerts = computed(() => {
    const readSet = new Set(this.readAlertIds());
    const computedAlerts = generateAlerts(
      this.credits(),
      this.todayIso(),
      this.settings(),
      readSet,
    );
    const custom = this.customAlerts().map((a) => ({
      ...a,
      read: readSet.has(a.id),
    }));
    return [...custom, ...computedAlerts];
  });

  readonly unreadAlertCount = computed(() => this.alerts().filter((a) => !a.read).length);

  constructor() {
    this.hydrate();
  }

  private hydrate(): void {
    if (!this.isBrowser) return;

    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PersistedState>;
        if (Array.isArray(parsed.credits)) {
          this.credits.set(parsed.credits);
          this.transactions.set(Array.isArray(parsed.transactions) ? parsed.transactions : []);
          this.settings.set({
            ...DEFAULT_NOTIFICATION_SETTINGS,
            ...(parsed.settings ?? {}),
          });
          this.readAlertIds.set(Array.isArray(parsed.readAlertIds) ? parsed.readAlertIds : []);
        }
      }
    } catch {
      // Keep clean empty local state if storage JSON is unreadable
    }
  }

  private persist(): void {
    if (!this.isBrowser) return;
    try {
      const payload: PersistedState = {
        credits: this.credits(),
        transactions: this.transactions(),
        settings: this.settings(),
        readAlertIds: this.readAlertIds(),
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota issues silently
    }
  }

  getCreditById(id: string): CreditItem | undefined {
    return this.credits().find((c) => c.id === id);
  }

  addCredit(item: Omit<CreditItem, 'id' | 'createdAt'>): CreditItem {
    const created: CreditItem = {
      ...item,
      currency: item.currency ?? this.i18n.currency(),
      id: `cred-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      createdAt: this.todayIso(),
    };
    this.credits.update((list) => [created, ...list]);
    this.persist();
    return created;
  }

  updateCredit(id: string, patch: Partial<CreditItem>): void {
    this.credits.update((list) => list.map((item) => (item.id === id ? { ...item, ...patch, id } : item)));
    this.persist();
  }

  deleteCredit(id: string): void {
    this.credits.update((list) => list.filter((item) => item.id !== id));
    this.persist();
  }

  recordCardTransaction(
    cardId: string,
    kind: 'withdraw' | 'deposit',
    amount: number,
    dateIso: string,
    note: string,
  ): TransactionRecord | null {
    const card = this.credits().find((c) => c.id === cardId && c.type === 'credit_card');
    if (!card) return null;

    const { updated, appliedAmount, note: cleanNote } = applyCardTransaction(
      card,
      kind,
      amount,
      dateIso,
      note,
    );
    if (appliedAmount <= 0) return null;

    const record: TransactionRecord = {
      id: `tx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      creditId: card.id,
      creditName: card.name,
      creditType: 'credit_card',
      kind,
      amount: appliedAmount,
      currency: card.currency ?? this.i18n.currency(),
      date: dateIso || this.todayIso(),
      note: cleanNote,
      balanceAfter: getCardAvailableBalance(updated),
      source: 'manual',
      createdAt: new Date().toISOString(),
    };

    this.credits.update((list) => list.map((c) => (c.id === cardId ? updated : c)));
    this.transactions.update((list) => [record, ...list]);
    this.persist();
    return record;
  }

  updateCardSetup(cardId: string, availableCardBalance: number, nextPaymentDate: string): boolean {
    const card = this.credits().find((c) => c.id === cardId && c.type === 'credit_card');
    if (!card) return false;

    const limit = card.creditLimit ?? card.totalAmount;
    const cleanCardBal = Math.round(availableCardBalance * 100) / 100;
    const debt = computeCardDebt(limit, cleanCardBal);
    const cleanDate = nextPaymentDate || card.nextPaymentDate;
    const billingCycles =
      debt > 0
        ? [
            {
              id: `cyc-${cleanDate}`,
              spendMonth: inferSpendMonthForDueDate(cleanDate, card.gracePeriodMonths ?? 2),
              dueDate: cleanDate,
              amount: debt,
            },
          ]
        : [];
    const nextAmount =
      debt === 0
        ? 0
        : card.minimumPayment && card.minimumPayment > 0
          ? Math.min(card.minimumPayment, debt)
          : debt;

    this.credits.update((list) =>
      list.map((c) =>
        c.id === cardId
          ? {
              ...c,
              cardBalance: cleanCardBal,
              balance: debt,
              billingCycles,
              nextPaymentDate: cleanDate,
              gracePeriodEndDate: cleanDate,
              nextPaymentAmount: nextAmount,
            }
          : c,
      ),
    );
    this.persist();
    return true;
  }

  upsertCardBillingCycle(
    cardId: string,
    dueDateIso: string,
    amount: number,
    existingCycleId?: string,
  ): boolean {
    const card = this.credits().find((c) => c.id === cardId && c.type === 'credit_card');
    if (!card || !dueDateIso) return false;
    const updated = upsertCardBillingCycleMath(card, dueDateIso, amount, existingCycleId);
    this.credits.update((list) => list.map((c) => (c.id === cardId ? updated : c)));
    this.persist();
    return true;
  }

  removeCardBillingCycle(cardId: string, cycleId: string): boolean {
    const card = this.credits().find((c) => c.id === cardId && c.type === 'credit_card');
    if (!card) return false;
    const updated = removeCardBillingCycleMath(card, cycleId);
    this.credits.update((list) => list.map((c) => (c.id === cardId ? updated : c)));
    this.persist();
    return true;
  }

  setCardCurrentBalance(
    cardId: string,
    newCardBalance: number,
    dateIso: string,
    note = '',
    nextPaymentDate?: string,
  ): TransactionRecord | null {
    const card = this.credits().find((c) => c.id === cardId && c.type === 'credit_card');
    if (!card) return null;

    const effectiveDate = dateIso || this.todayIso();
    const { updated, calculatedKind, calculatedAmount, note: cleanNote } = reconcileCardBalance(
      card,
      newCardBalance,
      note,
      effectiveDate,
    );

    const patchedCard: CreditItem =
      nextPaymentDate && nextPaymentDate !== updated.nextPaymentDate
        ? {
            ...updated,
            nextPaymentDate,
            gracePeriodEndDate: nextPaymentDate,
            billingCycles:
              updated.billingCycles && updated.billingCycles.length === 1
                ? [{ ...updated.billingCycles[0], dueDate: nextPaymentDate }]
                : updated.billingCycles,
          }
        : updated;

    if (!calculatedKind || calculatedAmount <= 0) {
      if (nextPaymentDate && nextPaymentDate !== card.nextPaymentDate) {
        this.credits.update((list) => list.map((c) => (c.id === cardId ? patchedCard : c)));
        this.persist();
      }
      return null;
    }

    const record: TransactionRecord = {
      id: `tx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      creditId: card.id,
      creditName: card.name,
      creditType: 'credit_card',
      kind: calculatedKind,
      amount: calculatedAmount,
      currency: card.currency ?? this.i18n.currency(),
      date: dateIso || this.todayIso(),
      note: cleanNote,
      balanceAfter: getCardAvailableBalance(patchedCard),
      source: 'balance_sync',
      createdAt: new Date().toISOString(),
    };

    this.credits.update((list) => list.map((c) => (c.id === cardId ? patchedCard : c)));
    this.transactions.update((list) => [record, ...list]);
    this.persist();
    return record;
  }

  recordPayment(
    creditId: string,
    customAmount?: number,
    stepIndex?: number,
    cycleId?: string,
  ): TransactionRecord | null {
    const target = this.credits().find((c) => c.id === creditId);
    if (!target) return null;

    const amountToApply = customAmount ?? target.nextPaymentAmount;
    const { updated, appliedAmount, note } = applyPaymentToCredit(
      target,
      amountToApply,
      this.todayIso(),
      stepIndex,
      cycleId,
    );

    if (appliedAmount <= 0) return null;

    const record: TransactionRecord = {
      id: `tx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      creditId: target.id,
      creditName: target.name,
      creditType: target.type,
      kind: target.type === 'credit_card' ? 'deposit' : 'payment',
      amount: appliedAmount,
      currency: target.currency ?? this.i18n.currency(),
      date: this.todayIso(),
      note,
      balanceAfter:
        target.type === 'credit_card' ? getCardAvailableBalance(updated) : updated.balance,
      source: 'monthly_payment',
      createdAt: new Date().toISOString(),
    };

    this.credits.update((list) => list.map((c) => (c.id === creditId ? updated : c)));
    this.transactions.update((list) => [record, ...list]);
    this.persist();
    return record;
  }

  recordCustomPayment(
    creditId: string,
    amount: number,
    dateIso?: string,
    note?: string,
  ): TransactionRecord | null {
    const target = this.credits().find((c) => c.id === creditId);
    if (!target || amount <= 0) return null;

    const effectiveDate = dateIso || this.todayIso();
    const { updated, appliedAmount, note: resolvedNote } = applyCustomPaymentToCredit(
      target,
      amount,
      effectiveDate,
      note,
    );

    if (appliedAmount <= 0) return null;

    const record: TransactionRecord = {
      id: `tx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      creditId: target.id,
      creditName: target.name,
      creditType: target.type,
      kind: target.type === 'credit_card' ? 'deposit' : 'payment',
      amount: appliedAmount,
      currency: target.currency ?? this.i18n.currency(),
      date: effectiveDate,
      note: resolvedNote || this.i18n.t('customPaymentNote'),
      balanceAfter:
        target.type === 'credit_card' ? getCardAvailableBalance(updated) : updated.balance,
      source: 'manual',
      createdAt: new Date().toISOString(),
    };

    this.credits.update((list) => list.map((c) => (c.id === creditId ? updated : c)));
    this.transactions.update((list) => [record, ...list]);
    this.persist();
    return record;
  }

  deleteTransaction(txId: string): void {
    this.transactions.update((list) => list.filter((t) => t.id !== txId));
    this.persist();
  }

  updateSettings(patch: Partial<NotificationSettings>): void {
    this.settings.update((prev) => ({ ...prev, ...patch }));
    this.persist();
  }

  markAlertRead(alertId: string): void {
    this.readAlertIds.update((ids) => (ids.includes(alertId) ? ids : [...ids, alertId]));
    this.persist();
  }

  markAllAlertsRead(): void {
    const allIds = this.alerts().map((a) => a.id);
    this.readAlertIds.update((existing) => Array.from(new Set([...existing, ...allIds])));
    this.persist();
  }

  addTestAlert(): AppAlert {
    const alert: AppAlert = {
      id: `alert-test-${Date.now()}`,
      creditId: 'test',
      title: 'Test Payment Reminder Active',
      message: `Reminders are configured ${this.settings().leadDays} days before due dates and penalty-free cutoffs.`,
      severity: 'info',
      dueDate: this.todayIso(),
      daysUntil: 0,
      kind: 'test',
      read: false,
    };
    this.customAlerts.update((list) => [alert, ...list.slice(0, 4)]);
    return alert;
  }

  exportBackupJson(): string {
    const payload: LocalBackupPayload = {
      version: 2,
      exportedAt: new Date().toISOString(),
      credits: this.credits(),
      transactions: this.transactions(),
      settings: this.settings(),
    };
    return JSON.stringify(payload, null, 2);
  }

  importBackupJson(rawJson: string): { ok: boolean; message: string } {
    try {
      const parsed = JSON.parse(rawJson) as Partial<LocalBackupPayload>;
      if (!Array.isArray(parsed.credits)) {
        return { ok: false, message: 'Backup file does not contain a valid credits list.' };
      }
      this.credits.set(parsed.credits);
      this.transactions.set(Array.isArray(parsed.transactions) ? parsed.transactions : []);
      if (parsed.settings) {
        this.settings.set({ ...DEFAULT_NOTIFICATION_SETTINGS, ...parsed.settings });
      }
      this.readAlertIds.set([]);
      this.persist();
      return { ok: true, message: `Imported ${parsed.credits.length} credits locally.` };
    } catch {
      return { ok: false, message: 'Could not read JSON file. Please choose a valid ClearDue backup.' };
    }
  }

  clearAllData(): void {
    this.credits.set([]);
    this.transactions.set([]);
    this.readAlertIds.set([]);
    this.customAlerts.set([]);
    this.persist();
  }
}
