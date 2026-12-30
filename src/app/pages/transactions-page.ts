import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { CurrencyCode, TransactionKind, TransactionRecord } from '../models/credit';
import { CreditStore } from '../services/credit-store';
import { ExchangeRates } from '../services/exchange-rates';
import { I18n } from '../services/i18n';
import { NotificationManager } from '../services/notification-manager';
import { diffDays, isSameMonth } from '../utils/credit-math';

type KindFilter = 'all' | TransactionKind;
type PeriodFilter = 'all' | 'month' | '30d';

@Component({
  selector: 'app-transactions-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule, ReactiveFormsModule, RouterLink],
  templateUrl: './transactions-page.html',
  styleUrl: './transactions-page.scss',
})
export class TransactionsPage {
  protected readonly store = inject(CreditStore);
  protected readonly i18n = inject(I18n);
  private readonly fx = inject(ExchangeRates);
  private readonly notifications = inject(NotificationManager);

  readonly kindOptions: KindFilter[] = ['all', 'withdraw', 'deposit', 'payment'];
  readonly kindFilter = signal<KindFilter>('all');
  readonly searchQuery = signal('');
  readonly accountFilter = signal('all');
  readonly periodFilter = signal<PeriodFilter>('all');

  readonly searchControl = new FormControl('', { nonNullable: true });
  readonly accountControl = new FormControl('all', { nonNullable: true });
  readonly periodControl = new FormControl<PeriodFilter>('all', { nonNullable: true });

  constructor() {
    this.searchControl.valueChanges.subscribe((v) => this.searchQuery.set(v.trim().toLowerCase()));
    this.accountControl.valueChanges.subscribe((v) => this.accountFilter.set(v));
    this.periodControl.valueChanges.subscribe((v) => this.periodFilter.set(v));
  }

  readonly filtered = computed(() => {
    const kind = this.kindFilter();
    const q = this.searchQuery();
    const accountId = this.accountFilter();
    const period = this.periodFilter();
    const today = this.store.todayIso();

    return this.store.transactions().filter((tx) => {
      if (kind !== 'all' && tx.kind !== kind) return false;
      if (accountId !== 'all' && tx.creditId !== accountId) return false;
      if (period === 'month' && !isSameMonth(tx.date, today)) return false;
      if (period === '30d' && diffDays(tx.date, today) > 30) return false;
      if (q) {
        const hay = `${tx.creditName} ${tx.note}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  });

  readonly totals = computed(() => {
    const displayCurrency = this.i18n.currency();
    // Subscribe to live rates signal
    this.fx.rates();
    let withdrawals = 0;
    let deposits = 0;
    for (const tx of this.filtered()) {
      const converted = this.fx.convert(tx.amount, this.txCurrency(tx), displayCurrency);
      if (tx.kind === 'withdraw') {
        withdrawals += converted;
      } else {
        deposits += converted;
      }
    }
    const net = Math.round((deposits - withdrawals) * 100) / 100;
    return {
      withdrawals: Math.round(withdrawals * 100) / 100,
      deposits: Math.round(deposits * 100) / 100,
      net,
    };
  });

  txCurrency(tx: TransactionRecord): CurrencyCode {
    return tx.currency ?? this.store.getCreditById(tx.creditId)?.currency ?? this.i18n.currency();
  }

  readonly hasActiveFilters = computed(
    () =>
      this.kindFilter() !== 'all' ||
      this.accountFilter() !== 'all' ||
      this.periodFilter() !== 'all' ||
      this.searchQuery().length > 0,
  );

  resetFilters(): void {
    this.kindFilter.set('all');
    this.searchControl.setValue('');
    this.accountControl.setValue('all');
    this.periodControl.setValue('all');
  }

  sourceLabel(tx: TransactionRecord): string {
    if (tx.source === 'balance_sync') return this.i18n.t('sourceSync');
    if (tx.source === 'monthly_payment') return this.i18n.t('sourceScheduled');
    return this.i18n.t('sourceManual');
  }

  deleteTx(tx: TransactionRecord): void {
    this.store.deleteTransaction(tx.id);
    this.notifications.pushToast(this.i18n.t('toastDeleted'), tx.creditName, 'info');
  }
}
