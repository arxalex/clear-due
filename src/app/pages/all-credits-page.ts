import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { CardBillingCycle, CreditItem, CreditType } from '../models/credit';
import { CreditStore } from '../services/credit-store';
import { I18n } from '../services/i18n';
import { NotificationManager } from '../services/notification-manager';
import {
  diffDays,
  getCardActiveBillingCycles,
  getCardAvailableBalance,
  getCardLimitPaidPercent,
  getCreditPaidPercent,
  getRemainingPaymentCount,
} from '../utils/credit-math';

type FilterType = 'all' | CreditType;

@Component({
  selector: 'app-all-credits-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule, ReactiveFormsModule, RouterLink],
  templateUrl: './all-credits-page.html',
  styleUrl: './all-credits-page.scss',
})
export class AllCreditsPage {
  protected readonly store = inject(CreditStore);
  protected readonly i18n = inject(I18n);
  private readonly notifications = inject(NotificationManager);

  protected readonly Math = Math;

  readonly activeFilter = signal<FilterType>('all');
  readonly searchQuery = signal('');
  readonly searchControl = new FormControl('', { nonNullable: true });

  readonly filterTabs: { key: FilterType }[] = [
    { key: 'all' },
    { key: 'credit_card' },
    { key: 'pay_in_4' },
    { key: 'installment' },
    { key: 'mortgage' },
  ];

  constructor() {
    this.searchControl.valueChanges.subscribe((val) => {
      this.searchQuery.set(val.trim().toLowerCase());
    });
  }

  readonly filteredCredits = computed(() => {
    const filter = this.activeFilter();
    const q = this.searchQuery();
    return this.store.credits().filter((c) => {
      if (filter !== 'all' && c.type !== filter) return false;
      if (!q) return true;
      return c.name.toLowerCase().includes(q);
    });
  });

  resetFilters(): void {
    this.activeFilter.set('all');
    this.searchControl.setValue('');
  }

  cardAvailable(card: CreditItem): number {
    return getCardAvailableBalance(card);
  }

  cardCycles(card: CreditItem): CardBillingCycle[] {
    return getCardActiveBillingCycles(card);
  }

  limitPaidPercent(card: CreditItem): number {
    return getCardLimitPaidPercent(card);
  }

  graceDaysLeft(card: CreditItem): number {
    if (!card.gracePeriodEndDate) return 0;
    return diffDays(this.store.todayIso(), card.gracePeriodEndDate);
  }

  paidStepsCount(credit: CreditItem): number {
    return (credit.payIn4Steps ?? []).filter((s) => s.paid).length;
  }

  paidPercent(credit: CreditItem): number {
    return getCreditPaidPercent(credit);
  }

  isMultiPayment(credit: CreditItem): boolean {
    if (credit.type !== 'installment' && credit.type !== 'mortgage') return false;
    return getRemainingPaymentCount(credit) > 1;
  }

  payCredit(credit: CreditItem): void {
    const rec = this.store.recordPayment(credit.id);
    if (rec) {
      this.notifications.pushToast(
        this.i18n.t('toastPaid'),
        `${this.i18n.formatMoney(rec.amount, rec.currency)} · ${rec.creditName}`,
        'success',
      );
    }
  }

  paySplitStep(credit: CreditItem, stepIndex: number, amount: number): void {
    const rec = this.store.recordPayment(credit.id, amount, stepIndex);
    if (rec) {
      this.notifications.pushToast(
        this.i18n.t('toastPaid'),
        `${this.i18n.formatMoney(rec.amount, rec.currency)} · ${rec.creditName}`,
        'success',
      );
    }
  }
}
