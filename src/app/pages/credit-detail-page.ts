import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { DateInput } from '../components/date-input';
import { CardBillingCycle } from '../models/credit';
import { CreditStore } from '../services/credit-store';
import { I18n } from '../services/i18n';
import { NotificationManager } from '../services/notification-manager';
import {
  buildCardProgressBars,
  CardProgressBarCell,
  diffDays,
  getCardActiveBillingCycles,
  getCardAvailableBalance,
  getCreditPaidPercent,
  getPaymentPrincipalAndInterest,
  getRemainingPaymentCount,
  roundMoney,
} from '../utils/credit-math';

@Component({
  selector: 'app-credit-detail-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule, RouterLink, ReactiveFormsModule, DateInput],
  host: {
    '(document:keydown.escape)': 'closeAllModals()',
  },
  templateUrl: './credit-detail-page.html',
  styleUrl: './credit-detail-page.scss',
})
export class CreditDetailPage {
  private readonly route = inject(ActivatedRoute);
  private readonly store = inject(CreditStore);
  private readonly notifications = inject(NotificationManager);
  protected readonly i18n = inject(I18n);

  private readonly creditId = this.route.snapshot.paramMap.get('id') ?? '';
  readonly barIndices = Array.from({ length: 28 }, (_, i) => i);
  readonly payModalOpen = signal<boolean>(false);
  readonly selectedPayTarget = signal<string>('all');
  readonly hoveredCycleId = signal<string | null>(null);

  readonly customPayModalOpen = signal<boolean>(false);
  readonly customPayAdvancedOpen = signal<boolean>(false);
  readonly customPayError = signal<string>('');
  readonly customAmountRaw = signal<string>('');

  readonly customPayForm = new FormGroup({
    amount: new FormControl('', { nonNullable: true }),
    date: new FormControl('', { nonNullable: true }),
    note: new FormControl('', { nonNullable: true }),
  });

  constructor() {
    this.customPayForm.controls.amount.valueChanges.subscribe((val) => {
      this.customAmountRaw.set(val);
      if (this.customPayError()) {
        this.customPayError.set('');
      }
    });
  }

  readonly credit = computed(() => this.store.getCreditById(this.creditId) ?? null);

  readonly customParsedAmount = computed<number>(() => {
    const num = Number(this.customAmountRaw());
    return Number.isFinite(num) && num > 0 ? roundMoney(num) : 0;
  });

  readonly customPreviewRemaining = computed<number | null>(() => {
    const c = this.credit();
    const amt = this.customParsedAmount();
    if (!c || amt <= 0 || amt > c.balance + 0.005) return null;
    return roundMoney(Math.max(0, c.balance - amt));
  });

  readonly customPayConfirmLabel = computed(() => {
    const c = this.credit();
    const amt = this.customParsedAmount();
    if (!c || amt <= 0) return this.i18n.t('pay');
    const capped = roundMoney(Math.min(amt, c.balance));
    return this.i18n.t('payAmountConfirm', { amt: this.i18n.formatMoney(capped, c.currency) });
  });

  readonly activeCycles = computed<CardBillingCycle[]>(() => {
    const c = this.credit();
    if (!c || c.type !== 'credit_card') return [];
    return getCardActiveBillingCycles(c);
  });

  readonly cardProgressBars = computed<CardProgressBarCell[]>(() => {
    const c = this.credit();
    if (!c || c.type !== 'credit_card') return [];
    return buildCardProgressBars(c, this.barIndices.length);
  });

  readonly payModalConfirmLabel = computed(() => {
    const c = this.credit();
    if (!c) return this.i18n.t('paid');
    const target = this.selectedPayTarget();
    if (target === 'all') {
      return this.i18n.t('payAllConfirm', { amt: this.i18n.formatMoney(c.balance, c.currency) });
    }
    const cycle = this.activeCycles().find((item) => item.id === target);
    const amount = cycle ? cycle.amount : c.balance;
    return this.i18n.t('markSelectedPaid', { amt: this.i18n.formatMoney(amount, c.currency) });
  });

  readonly isMultiPaymentLoanOrMortgage = computed(() => {
    const c = this.credit();
    if (!c || (c.type !== 'installment' && c.type !== 'mortgage')) return false;
    return getRemainingPaymentCount(c) > 1;
  });

  readonly primaryPayButtonLabel = computed(() =>
    this.isMultiPaymentLoanOrMortgage() ? this.i18n.t('payNextPayment') : this.i18n.t('paid'),
  );

  readonly recentTransactions = computed(() =>
    this.store
      .transactions()
      .filter((tx) => tx.creditId === this.creditId)
      .slice(0, 6),
  );

  readonly heroLabel = computed(() => {
    const c = this.credit();
    if (!c || c.type === 'credit_card') return '';
    if (c.type === 'pay_in_4') return this.i18n.t('nextPartLabel');
    return this.i18n.t('monthlyPayLabel').replace(' *', '');
  });

  readonly heroAmount = computed(() => {
    const c = this.credit();
    if (!c) return 0;
    if (c.type === 'credit_card') return c.balance;
    return c.nextPaymentAmount > 0 ? c.nextPaymentAmount : c.balance;
  });

  readonly progressTitle = computed(() => {
    const c = this.credit();
    if (!c) return '';
    return c.type === 'credit_card' ? this.i18n.t('creditUsedLabel') : this.i18n.t('paidOffLabel');
  });

  readonly progressPercent = computed(() => {
    const c = this.credit();
    return c ? getCreditPaidPercent(c) : 0;
  });

  readonly filledBars = computed(() => Math.round((this.progressPercent() / 100) * this.barIndices.length));

  readonly progressLeftCaption = computed(() => {
    const c = this.credit();
    if (!c) return '';
    if (c.type === 'credit_card') {
      return `${this.i18n.t('currentBalance')}: ${this.i18n.formatMoney(getCardAvailableBalance(c), c.currency)}`;
    }
    const paid = roundMoney(Math.max(0, c.totalAmount - c.balance));
    return this.i18n.t('paidAmountShort', { amt: this.i18n.formatMoney(paid, c.currency) });
  });

  readonly progressRightCaption = computed(() => {
    const c = this.credit();
    if (!c) return '';
    if (c.type === 'credit_card') {
      const limit = c.creditLimit ?? c.totalAmount;
      return `${this.i18n.t('creditLimitShort')}: ${this.i18n.formatMoney(limit, c.currency)}`;
    }
    return this.i18n.t('leftAmountShort', { amt: this.i18n.formatMoney(c.balance, c.currency) });
  });

  readonly paymentBreakdown = computed(() => {
    const c = this.credit();
    return c ? getPaymentPrincipalAndInterest(c) : null;
  });

  readonly callout = computed(() => {
    const c = this.credit();
    if (!c) return { icon: 'info', title: '', body: '' };

    if (c.balance <= 0) {
      return {
        icon: 'verified',
        title: this.i18n.t('allPaidSummaryTitle'),
        body: this.i18n.t('allPaidSummaryBody'),
      };
    }

    if (c.type === 'credit_card' && c.gracePeriodEndDate) {
      const days = diffDays(this.store.todayIso(), c.gracePeriodEndDate);
      return {
        icon: days < 0 ? 'warning_amber' : 'auto_awesome',
        title: days < 0 ? this.i18n.t('graceExpiredTitle') : this.i18n.t('graceActiveTitle'),
        body: this.i18n.t('graceSummaryBody', {
          amt: this.i18n.formatMoney(c.nextPaymentAmount > 0 ? c.nextPaymentAmount : c.balance, c.currency),
          date: this.i18n.formatShortDate(c.gracePeriodEndDate),
        }),
      };
    }

    return {
      icon: 'event',
      title: this.i18n.t('paymentSummaryTitle'),
      body: this.i18n.t('paymentSummaryBody', {
        amt: this.i18n.formatMoney(c.nextPaymentAmount > 0 ? c.nextPaymentAmount : c.balance, c.currency),
        date: this.i18n.formatShortDate(c.nextPaymentDate),
      }),
    };
  });

  cycleDaysLeft(cycle: CardBillingCycle): number {
    return diffDays(this.store.todayIso(), cycle.dueDate);
  }

  private readonly cyclePalette = [
    'bg-[#F9843B]',
    'bg-[#FBBF24]',
    'bg-sky-400',
    'bg-violet-400',
    'bg-pink-400',
  ];

  cycleColorClass(index: number, cycle?: CardBillingCycle): string {
    if (cycle && this.cycleDaysLeft(cycle) < 0) {
      return 'bg-red-400';
    }
    return this.cyclePalette[index % this.cyclePalette.length];
  }

  cardBarCellClass(cell: CardProgressBarCell): string {
    const hovered = this.hoveredCycleId();
    if (cell.kind === 'paid') {
      return hovered ? 'bg-emerald-400/45' : 'bg-emerald-400';
    }
    const cycle = this.activeCycles().find((c) => c.id === cell.cycleId);
    const baseColor = this.cycleColorClass(cell.cycleIndex ?? 0, cycle);
    if (hovered && hovered !== cell.cycleId) {
      return `${baseColor} opacity-35`;
    }
    return baseColor;
  }

  onLegendCycleClick(cycle: CardBillingCycle): void {
    if (this.activeCycles().length > 1) {
      this.selectedPayTarget.set(cycle.id);
      this.payModalOpen.set(true);
    }
  }

  closeAllModals(): void {
    this.closePayModal();
    this.closeCustomPayModal();
  }

  closePayModal(): void {
    if (this.payModalOpen()) {
      this.payModalOpen.set(false);
    }
  }

  openCustomPayModal(): void {
    const c = this.credit();
    if (!c || c.balance <= 0) return;
    this.customPayError.set('');
    this.customPayAdvancedOpen.set(false);
    this.customPayForm.reset({
      amount: '',
      date: this.store.todayIso(),
      note: '',
    });
    this.customAmountRaw.set('');
    this.customPayModalOpen.set(true);
  }

  closeCustomPayModal(): void {
    if (this.customPayModalOpen()) {
      this.customPayModalOpen.set(false);
    }
  }

  fillCustomFullAmount(): void {
    const c = this.credit();
    if (!c || c.balance <= 0) return;
    const val = String(c.balance);
    this.customPayForm.controls.amount.setValue(val);
    this.customAmountRaw.set(val);
    this.customPayError.set('');
  }

  submitCustomPayment(): void {
    const c = this.credit();
    if (!c || c.balance <= 0) return;

    const amt = Number(this.customPayForm.controls.amount.value);
    if (!Number.isFinite(amt) || amt <= 0) {
      this.customPayError.set(this.i18n.t('invalidAmount'));
      return;
    }
    if (amt > c.balance + 0.005) {
      this.customPayError.set(this.i18n.t('maxAmountError'));
      return;
    }

    const dateIso = this.customPayForm.controls.date.value || this.store.todayIso();
    const note = this.customPayForm.controls.note.value.trim();
    const rec = this.store.recordCustomPayment(c.id, roundMoney(amt), dateIso, note);
    if (rec) {
      this.customPayModalOpen.set(false);
      this.notifications.pushToast(
        this.i18n.t('toastPaid'),
        `${this.i18n.formatMoney(rec.amount, rec.currency)} · ${rec.creditName}`,
        'success',
      );
    }
  }

  confirmPayModal(): void {
    const c = this.credit();
    if (!c) return;
    const target = this.selectedPayTarget();
    this.payModalOpen.set(false);

    if (target === 'all') {
      const rec = this.store.recordPayment(c.id, c.balance);
      if (rec) {
        this.notifications.pushToast(
          this.i18n.t('toastPaid'),
          `${this.i18n.formatMoney(rec.amount, rec.currency)} · ${rec.creditName}`,
          'success',
        );
      }
      return;
    }

    const cycle = this.activeCycles().find((item) => item.id === target);
    if (cycle) {
      this.markCyclePaid(cycle);
    }
  }

  markCyclePaid(cycle: CardBillingCycle): void {
    const c = this.credit();
    if (!c) return;
    const rec = this.store.recordPayment(c.id, cycle.amount, undefined, cycle.id);
    if (rec) {
      this.notifications.pushToast(
        this.i18n.t('toastPaid'),
        `${this.i18n.formatMoney(rec.amount, rec.currency)} · ${rec.creditName}`,
        'success',
      );
    }
  }

  markPaid(): void {
    const c = this.credit();
    if (!c) return;
    const cycles = this.activeCycles();
    if (c.type === 'credit_card' && cycles.length > 1) {
      this.selectedPayTarget.set(cycles[0].id);
      this.payModalOpen.set(true);
      return;
    }

    const firstCycle = cycles[0];
    const rec = this.store.recordPayment(
      c.id,
      firstCycle ? firstCycle.amount : undefined,
      undefined,
      firstCycle?.id,
    );
    if (rec) {
      this.notifications.pushToast(
        this.i18n.t('toastPaid'),
        `${this.i18n.formatMoney(rec.amount, rec.currency)} · ${rec.creditName}`,
        'success',
      );
    }
  }

  paySplitStep(stepIndex: number, amount: number): void {
    const c = this.credit();
    if (!c) return;
    const rec = this.store.recordPayment(c.id, amount, stepIndex);
    if (rec) {
      this.notifications.pushToast(
        this.i18n.t('toastPaid'),
        `${this.i18n.formatMoney(rec.amount, rec.currency)} · ${rec.creditName}`,
        'success',
      );
    }
  }
}
