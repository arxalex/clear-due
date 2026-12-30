import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { CardBillingCycle, CreditItem, ScheduledPayment } from '../models/credit';
import { CreditStore } from '../services/credit-store';
import { I18n } from '../services/i18n';
import { NotificationManager } from '../services/notification-manager';
import { PwaManager } from '../services/pwa-manager';
import {
  diffDays,
  getCardActiveBillingCycles,
  getCardAvailableBalance,
  getCardLimitPaidPercent,
} from '../utils/credit-math';

@Component({
  selector: 'app-home-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule, RouterLink],
  templateUrl: './home-page.html',
  styleUrl: './home-page.scss',
})
export class HomePage {
  protected readonly store = inject(CreditStore);
  protected readonly i18n = inject(I18n);
  private readonly notifications = inject(NotificationManager);
  protected readonly pwa = inject(PwaManager);

  protected readonly Math = Math;

  readonly summary = this.store.summary;
  readonly monthActivity = this.store.currentMonthActivity;
  readonly creditCards = this.store.creditCards;

  readonly currentMonthName = computed(() => this.i18n.formatMonthName(this.store.todayIso()));

  cardAvailable(card: CreditItem): number {
    return getCardAvailableBalance(card);
  }

  graceDaysLeft(card: CreditItem): number {
    if (!card.gracePeriodEndDate) return 0;
    return diffDays(this.store.todayIso(), card.gracePeriodEndDate);
  }

  private readonly cyclePalette = [
    'bg-[#F9843B]',
    'bg-amber-400',
    'bg-sky-500',
    'bg-violet-500',
    'bg-pink-500',
  ];

  cycleColorClass(index: number, cycle: CardBillingCycle): string {
    if (diffDays(this.store.todayIso(), cycle.dueDate) < 0) {
      return 'bg-red-500';
    }
    return this.cyclePalette[index % this.cyclePalette.length];
  }

  cardCycles(card: CreditItem): CardBillingCycle[] {
    return getCardActiveBillingCycles(card);
  }

  cardCycleSegments(
    card: CreditItem,
  ): { cycle: CardBillingCycle; widthPct: number; colorClass: string }[] {
    const cycles = this.cardCycles(card);
    if (cycles.length === 0) return [];
    const unpaidPct = Math.max(0, 100 - this.limitPaidPercent(card));
    if (unpaidPct <= 0) return [];
    const totalAmt = cycles.reduce((sum, c) => sum + c.amount, 0);
    if (totalAmt <= 0) return [];
    return cycles.map((cycle, idx) => ({
      cycle,
      widthPct: Math.max(2, (cycle.amount / totalAmt) * unpaidPct),
      colorClass: this.cycleColorClass(idx, cycle),
    }));
  }

  limitPaidPercent(card: CreditItem): number {
    return getCardLimitPaidPercent(card);
  }

  markPaid(item: ScheduledPayment): void {
    const record = this.store.recordPayment(item.creditId, item.amount, item.stepIndex, item.cycleId);
    if (record) {
      this.notifications.pushToast(
        this.i18n.t('toastPaid'),
        `${this.i18n.formatMoney(record.amount, record.currency)} · ${record.creditName}`,
        'success',
      );
    }
  }
}
