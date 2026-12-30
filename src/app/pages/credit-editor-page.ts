import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { DateInput } from '../components/date-input';
import { InfoTip } from '../components/info-tip';
import {
  CreditItem,
  CreditType,
  CurrencyCode,
  SUPPORTED_CURRENCIES,
} from '../models/credit';
import { CreditStore } from '../services/credit-store';
import { I18n } from '../services/i18n';
import { NotificationManager } from '../services/notification-manager';
import {
  addDaysIso,
  buildPayIn4Steps,
  calculateGraceEndDate,
  calculateNextDateForDayOfMonth,
  computeCardDebt,
  computePayIn4Balance,
  getCardAvailableBalance,
  getNextUnpaidPayIn4Step,
  roundMoney,
} from '../utils/credit-math';

const SLUG_TO_TYPE: Record<string, CreditType> = {
  'credit-card': 'credit_card',
  split: 'pay_in_4',
  'pay-in-4': 'pay_in_4',
  installment: 'installment',
  mortgage: 'mortgage',
};

@Component({
  selector: 'app-credit-editor-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, MatIconModule, RouterLink, InfoTip, DateInput],
  templateUrl: './credit-editor-page.html',
  styleUrl: './credit-editor-page.scss',
})
export class CreditEditorPage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly store = inject(CreditStore);
  private readonly notifications = inject(NotificationManager);
  protected readonly i18n = inject(I18n);

  readonly creditType = signal<CreditType>('credit_card');
  readonly editingCredit = signal<CreditItem | null>(null);
  readonly notFound = signal<boolean>(false);
  readonly submitted = signal<boolean>(false);
  readonly formError = signal<string>('');
  readonly confirmDelete = signal<boolean>(false);
  readonly advancedOpen = signal<boolean>(false);

  readonly cutoffDayOptions = Array.from({ length: 28 }, (_, i) => i + 1);
  readonly paymentDayOptions = Array.from({ length: 31 }, (_, i) => i + 1);
  readonly currencies = SUPPORTED_CURRENCIES;

  readonly isEditMode = computed(() => this.editingCredit() !== null);
  readonly typeLabel = computed(() => this.i18n.typeLabel(this.creditType()));

  readonly form = new FormGroup({
    name: new FormControl<string>('', { nonNullable: true, validators: [Validators.required] }),
    currency: new FormControl<CurrencyCode>(this.i18n.currency(), { nonNullable: true }),
    balance: new FormControl<number>(0, { nonNullable: true, validators: [Validators.min(0)] }),
    totalAmount: new FormControl<number>(10000, {
      nonNullable: true,
      validators: [Validators.required, Validators.min(1)],
    }),
    nextPaymentDate: new FormControl<string>(this.store.todayIso(), {
      nonNullable: true,
      validators: [Validators.required],
    }),
    paymentDayOfMonth: new FormControl<number>(1, {
      nonNullable: true,
      validators: [Validators.min(1), Validators.max(31)],
    }),
    nextPaymentAmount: new FormControl<number>(0, {
      nonNullable: true,
      validators: [Validators.min(0)],
    }),
    apr: new FormControl<number>(0, { nonNullable: true, validators: [Validators.min(0)] }),
    gracePeriodMonths: new FormControl<number>(2, { nonNullable: true, validators: [Validators.min(1)] }),
    graceCutoffDay: new FormControl<number>(0, { nonNullable: true }),
    splitPaymentCount: new FormControl<number>(4, { nonNullable: true, validators: [Validators.min(2)] }),
    totalInstallments: new FormControl<number>(12, { nonNullable: true, validators: [Validators.min(2)] }),
    paidInstallments: new FormControl<number>(1, { nonNullable: true, validators: [Validators.min(0)] }),
    payIn4IntervalDays: new FormControl<number>(30, { nonNullable: true, validators: [Validators.min(7)] }),
    remainingMonths: new FormControl<number>(300, { nonNullable: true, validators: [Validators.min(1)] }),
    escrowAmount: new FormControl<number>(0, { nonNullable: true, validators: [Validators.min(0)] }),
    includeInPayThisMonth: new FormControl<boolean>(true, { nonNullable: true }),
    includeInPayTotal: new FormControl<boolean>(true, { nonNullable: true }),
    notes: new FormControl<string>('', { nonNullable: true }),
  });

  constructor() {
    const idParam = this.route.snapshot.paramMap.get('id');
    const typeSlug = this.route.snapshot.paramMap.get('type');
    const today = this.store.todayIso();

    if (idParam) {
      const found = this.store.getCreditById(idParam);
      if (!found) {
        this.notFound.set(true);
        return;
      }
      this.editingCredit.set(found);
      this.creditType.set(found.type);
      this.form.patchValue({
        name: found.name,
        currency: found.currency ?? this.i18n.currency(),
        balance: found.balance,
        totalAmount: found.creditLimit ?? found.totalAmount,
        nextPaymentDate:
          found.type === 'pay_in_4' && found.payIn4Steps?.length
            ? found.payIn4Steps[0].dueDate
            : found.nextPaymentDate,
        paymentDayOfMonth:
          found.paymentDayOfMonth ?? (Number(found.nextPaymentDate.split('-')[2]) || 1),
        nextPaymentAmount: found.nextPaymentAmount,
        apr: found.apr,
        gracePeriodMonths: found.gracePeriodMonths ?? 2,
        graceCutoffDay: found.graceCutoffDay ?? 0,
        splitPaymentCount: found.payIn4Steps?.length ?? 4,
        totalInstallments: found.totalInstallments ?? 12,
        paidInstallments:
          found.type === 'pay_in_4' && found.payIn4Steps
            ? found.payIn4Steps.filter((s) => s.paid).length
            : (found.paidInstallments ?? 0),
        remainingMonths: found.remainingMonths ?? 300,
        escrowAmount: found.escrowAmount ?? 0,
        includeInPayThisMonth: found.includeInPayThisMonth !== false,
        includeInPayTotal: found.includeInPayTotal !== false,
        notes: found.notes ?? '',
      });
      return;
    }

    const resolvedType = (typeSlug && SLUG_TO_TYPE[typeSlug]) || 'credit_card';
    this.creditType.set(resolvedType);

    if (resolvedType === 'credit_card') {
      const calcGrace = calculateGraceEndDate(today, 2, 0);
      this.form.patchValue({
        balance: 0,
        totalAmount: 10000,
        nextPaymentDate: calcGrace,
        nextPaymentAmount: 0,
        apr: 0,
        gracePeriodMonths: 2,
        graceCutoffDay: 0,
      });
    } else if (resolvedType === 'pay_in_4') {
      this.form.patchValue({
        totalAmount: 400,
        nextPaymentDate: today,
        splitPaymentCount: 4,
        paidInstallments: 1,
        payIn4IntervalDays: 30,
        apr: 0,
      });
    } else if (resolvedType === 'installment') {
      const defaultPayDay = Number(addDaysIso(today, 2).split('-')[2]) || 1;
      this.form.patchValue({
        totalAmount: 1200,
        balance: 1000,
        nextPaymentAmount: 100,
        paymentDayOfMonth: defaultPayDay,
        nextPaymentDate: calculateNextDateForDayOfMonth(today, defaultPayDay),
        totalInstallments: 12,
        paidInstallments: 2,
        apr: 0,
      });
    } else if (resolvedType === 'mortgage') {
      this.form.patchValue({
        totalAmount: 350000,
        balance: 310000,
        nextPaymentAmount: 2250,
        escrowAmount: 0,
        apr: 6.125,
        remainingMonths: 312,
        paymentDayOfMonth: 1,
        nextPaymentDate: calculateNextDateForDayOfMonth(today, 1),
      });
    }
  }

  showError(controlName: keyof typeof this.form.controls): boolean {
    const ctrl = this.form.controls[controlName];
    return ctrl.invalid && (ctrl.touched || this.submitted());
  }

  toggleInclude(field: 'includeInPayThisMonth' | 'includeInPayTotal'): void {
    const ctrl = this.form.controls[field];
    ctrl.setValue(!ctrl.value);
  }

  setCreditCurrency(cur: CurrencyCode): void {
    this.form.controls.currency.setValue(cur);
  }

  onSubmit(): void {
    this.submitted.set(true);
    this.form.markAllAsTouched();
    this.formError.set('');

    const raw = this.form.getRawValue();
    const type = this.creditType();
    const name = raw.name.trim();
    const provider = '';

    if (!name || !raw.nextPaymentDate) {
      this.formError.set(this.i18n.t('requiredError'));
      return;
    }

    if (Number(raw.totalAmount) <= 0) {
      this.formError.set(this.i18n.t('amountError'));
      return;
    }

    let payload: Omit<CreditItem, 'id' | 'createdAt'>;

    const currency: CurrencyCode = raw.currency;
    const includeInPayThisMonth = Boolean(raw.includeInPayThisMonth);
    const includeInPayTotal = Boolean(raw.includeInPayTotal);

    if (type === 'pay_in_4') {
      const total = roundMoney(Number(raw.totalAmount));
      const count = Math.max(2, Math.min(36, Number(raw.splitPaymentCount) || 4));
      const paidCount = Math.min(count - 1, Math.max(0, Number(raw.paidInstallments) || 0));
      const interval = Math.max(7, Number(raw.payIn4IntervalDays) || 30);
      const steps = buildPayIn4Steps(total, raw.nextPaymentDate, paidCount, interval, count);
      const nextStep = getNextUnpaidPayIn4Step(steps);

      payload = {
        type: 'pay_in_4',
        name,
        provider,
        currency,
        totalAmount: total,
        balance: computePayIn4Balance(steps),
        nextPaymentDate: nextStep ? nextStep.dueDate : steps[steps.length - 1].dueDate,
        nextPaymentAmount: nextStep ? nextStep.amount : 0,
        apr: Number(raw.apr) || 0,
        payIn4Steps: steps,
        includeInPayThisMonth,
        includeInPayTotal,
        notes: raw.notes.trim() || undefined,
      };
    } else if (type === 'installment') {
      const existingLoan = this.editingCredit();
      const payDay = Math.max(1, Math.min(31, Number(raw.paymentDayOfMonth) || 1));
      const prevPayDay =
        existingLoan?.paymentDayOfMonth ??
        (existingLoan ? Number(existingLoan.nextPaymentDate.split('-')[2]) : undefined);
      const nextDue =
        existingLoan && prevPayDay === payDay
          ? existingLoan.nextPaymentDate
          : calculateNextDateForDayOfMonth(this.store.todayIso(), payDay);
      payload = {
        type: 'installment',
        name,
        provider,
        currency,
        totalAmount: roundMoney(Number(raw.totalAmount)),
        balance: roundMoney(Math.max(0, Number(raw.balance))),
        nextPaymentDate: nextDue,
        nextPaymentAmount: roundMoney(Math.max(1, Number(raw.nextPaymentAmount))),
        apr: Number(raw.apr) || 0,
        paymentDayOfMonth: payDay,
        totalInstallments: Math.max(2, Number(raw.totalInstallments) || 12),
        paidInstallments: Math.max(0, Number(raw.paidInstallments) || 0),
        includeInPayThisMonth,
        includeInPayTotal,
        notes: raw.notes.trim() || undefined,
      };
    } else if (type === 'mortgage') {
      const existingMort = this.editingCredit();
      const balance = roundMoney(Math.max(1, Number(raw.balance)));
      const total = roundMoney(Math.max(balance, Number(raw.totalAmount)));
      const payDay = Math.max(1, Math.min(31, Number(raw.paymentDayOfMonth) || 1));
      const prevPayDay =
        existingMort?.paymentDayOfMonth ??
        (existingMort ? Number(existingMort.nextPaymentDate.split('-')[2]) : undefined);
      const nextDue =
        existingMort && prevPayDay === payDay
          ? existingMort.nextPaymentDate
          : calculateNextDateForDayOfMonth(this.store.todayIso(), payDay);
      payload = {
        type: 'mortgage',
        name,
        provider,
        currency,
        totalAmount: total,
        balance,
        nextPaymentDate: nextDue,
        nextPaymentAmount: roundMoney(Math.max(1, Number(raw.nextPaymentAmount))),
        apr: Number(raw.apr) || 0,
        paymentDayOfMonth: payDay,
        remainingMonths: Math.max(1, Number(raw.remainingMonths) || 360),
        totalMonths: 360,
        escrowAmount: roundMoney(Math.max(0, Number(raw.escrowAmount) || 0)),
        includeInPayThisMonth,
        includeInPayTotal,
        notes: raw.notes.trim() || undefined,
      };
    } else {
      const existingCard = this.editingCredit();
      const limit = roundMoney(Math.max(1, Number(raw.totalAmount)));
      const graceMonths = Math.max(1, Math.min(24, Number(raw.gracePeriodMonths) || 2));
      const graceDay = Math.max(0, Math.min(28, Number(raw.graceCutoffDay) || 0));
      const calculatedGraceEnd = calculateGraceEndDate(this.store.todayIso(), graceMonths, graceDay);
      const cardBal = existingCard ? getCardAvailableBalance(existingCard) : limit;
      const debt = computeCardDebt(limit, cardBal);
      const nextDue = existingCard ? existingCard.nextPaymentDate : calculatedGraceEnd;
      const graceChanged =
        existingCard &&
        (existingCard.gracePeriodMonths !== graceMonths || existingCard.graceCutoffDay !== graceDay);
      payload = {
        type: 'credit_card',
        name,
        provider,
        currency,
        totalAmount: limit,
        creditLimit: limit,
        cardBalance: cardBal,
        balance: debt,
        nextPaymentDate: nextDue,
        nextPaymentAmount: debt,
        gracePeriodMonths: graceMonths,
        gracePeriodDays: graceMonths * 31,
        graceCutoffDay: graceDay,
        gracePeriodEndDate:
          !existingCard || graceChanged
            ? calculatedGraceEnd
            : (existingCard.gracePeriodEndDate ?? calculatedGraceEnd),
        apr: Number(raw.apr) || 0,
        includeInPayThisMonth,
        includeInPayTotal,
        notes: raw.notes.trim() || undefined,
      };
    }

    const existing = this.editingCredit();
    if (existing) {
      this.store.updateCredit(existing.id, payload);
      this.notifications.pushToast(this.i18n.t('toastUpdated'), name, 'success');
      void this.router.navigate(['/credits', existing.id]);
    } else {
      const created = this.store.addCredit(payload);
      if (type === 'credit_card') {
        void this.router.navigate(['/cards', created.id, 'transaction'], {
          queryParams: { mode: 'balance', setup: '1' },
        });
      } else {
        this.notifications.pushToast(this.i18n.t('toastSaved'), name, 'success');
        void this.router.navigate(['/']);
      }
    }
  }

  deleteCurrent(): void {
    const existing = this.editingCredit();
    if (!existing) return;
    this.store.deleteCredit(existing.id);
    this.notifications.pushToast(this.i18n.t('toastDeleted'), existing.name, 'info');
    void this.router.navigate(['/credits']);
  }
}
