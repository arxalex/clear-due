import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { DateInput } from '../components/date-input';
import { InfoTip } from '../components/info-tip';
import { CreditStore } from '../services/credit-store';
import { I18n } from '../services/i18n';
import { NotificationManager } from '../services/notification-manager';
import {
  calculateGraceEndForSpendDate,
  computeCardDebt,
  getCardAvailableBalance,
  roundMoney,
} from '../utils/credit-math';

type EntryMode = 'transaction' | 'balance';

@Component({
  selector: 'app-card-transaction-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, MatIconModule, RouterLink, InfoTip, DateInput],
  templateUrl: './card-transaction-page.html',
  styleUrl: './card-transaction-page.scss',
})
export class CardTransactionPage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly store = inject(CreditStore);
  private readonly notifications = inject(NotificationManager);
  protected readonly i18n = inject(I18n);

  private readonly cardId = this.route.snapshot.paramMap.get('id') ?? '';
  readonly card = computed(() => {
    const found = this.store.getCreditById(this.cardId);
    return found && found.type === 'credit_card' ? found : null;
  });

  readonly cardLimit = computed(() => {
    const c = this.card();
    return c ? (c.creditLimit ?? c.totalAmount) : 0;
  });

  readonly currentCardBalance = computed(() => {
    const c = this.card();
    return c ? getCardAvailableBalance(c) : 0;
  });

  readonly isSetup = signal<boolean>(this.route.snapshot.queryParamMap.get('setup') === '1');
  readonly mode = signal<EntryMode>(
    this.route.snapshot.queryParamMap.get('mode') === 'balance' ||
      this.route.snapshot.queryParamMap.get('setup') === '1'
      ? 'balance'
      : 'transaction',
  );
  readonly txKind = signal<'withdraw' | 'deposit'>('withdraw');
  readonly errorText = signal<string>('');
  readonly txAdvancedOpen = signal<boolean>(false);
  readonly advancedOpen = signal<boolean>(false);
  readonly customDueEdited = signal<boolean>(false);

  readonly txAmountSignal = signal<number | null>(null);
  readonly txDateSignal = signal<string>(this.store.todayIso());
  readonly targetBalanceSignal = signal<number>(this.currentCardBalance());
  readonly balanceDateSignal = signal<string>(this.store.todayIso());
  readonly customDueDateSignal = signal<string>('');

  readonly txForm = new FormGroup({
    amount: new FormControl<number | null>(null, [Validators.required, Validators.min(0.01)]),
    date: new FormControl<string>(this.store.todayIso(), {
      nonNullable: true,
      validators: [Validators.required],
    }),
    note: new FormControl<string>('', { nonNullable: true }),
  });

  readonly autoGraceForBalanceDate = computed(() => {
    const c = this.card();
    const dateIso = this.balanceDateSignal() || this.store.todayIso();
    return calculateGraceEndForSpendDate(
      dateIso,
      c?.gracePeriodMonths ?? 2,
      c?.graceCutoffDay ?? 0,
    );
  });

  readonly effectiveBalanceGraceDate = computed(() => {
    if (this.customDueEdited() && this.customDueDateSignal()) {
      return this.customDueDateSignal();
    }
    return this.autoGraceForBalanceDate();
  });

  readonly balanceForm = new FormGroup({
    newBalance: new FormControl<number>(this.currentCardBalance(), {
      nonNullable: true,
      validators: [Validators.required],
    }),
    nextPaymentDate: new FormControl<string>(this.autoGraceForBalanceDate(), {
      nonNullable: true,
    }),
    date: new FormControl<string>(this.store.todayIso(), {
      nonNullable: true,
      validators: [Validators.required],
    }),
    note: new FormControl<string>('', { nonNullable: true }),
  });

  readonly cardTransactions = computed(() =>
    this.store
      .transactions()
      .filter((t) => t.creditId === this.cardId)
      .slice(0, 5),
  );

  readonly txPreview = computed<{ cardBalance: number; debt: number; graceDueDate: string } | null>(() => {
    const current = this.card();
    const amt = this.txAmountSignal();
    if (!current || amt === null || Number.isNaN(amt) || amt <= 0) return null;
    const prev = this.currentCardBalance();
    const nextCardBal =
      this.txKind() === 'withdraw' ? roundMoney(prev - amt) : roundMoney(prev + amt);
    const graceDueDate = calculateGraceEndForSpendDate(
      this.txDateSignal() || this.store.todayIso(),
      current.gracePeriodMonths ?? 2,
      current.graceCutoffDay ?? 0,
    );
    return {
      cardBalance: nextCardBal,
      debt: computeCardDebt(this.cardLimit(), nextCardBal),
      graceDueDate,
    };
  });

  readonly targetDebtPreview = computed(() => {
    const raw = this.targetBalanceSignal();
    const safe = Number.isFinite(raw) ? raw : this.currentCardBalance();
    return computeCardDebt(this.cardLimit(), safe);
  });

  readonly autoCalcPreview = computed(() => {
    const current = this.card();
    const rawTarget = this.targetBalanceSignal();
    const target = roundMoney(Number.isFinite(rawTarget) ? rawTarget : this.currentCardBalance());
    if (!current) {
      return { kind: null as 'withdraw' | 'deposit' | null, amount: 0, target };
    }
    const diff = roundMoney(target - this.currentCardBalance());
    if (diff < 0) return { kind: 'withdraw' as const, amount: Math.abs(diff), target };
    if (diff > 0) return { kind: 'deposit' as const, amount: diff, target };
    return { kind: null as 'withdraw' | 'deposit' | null, amount: 0, target };
  });

  constructor() {
    this.txForm.controls.amount.valueChanges.subscribe((val) => {
      this.txAmountSignal.set(val !== null ? Number(val) : null);
    });
    this.txForm.controls.date.valueChanges.subscribe((val) => {
      this.txDateSignal.set(val || this.store.todayIso());
    });
    this.balanceForm.controls.newBalance.valueChanges.subscribe((val) => {
      this.targetBalanceSignal.set(Number(val));
    });
    this.balanceForm.controls.date.valueChanges.subscribe((val) => {
      const nextDate = val || this.store.todayIso();
      this.balanceDateSignal.set(nextDate);
      if (!this.customDueEdited()) {
        this.balanceForm.controls.nextPaymentDate.setValue(this.autoGraceForBalanceDate(), {
          emitEvent: false,
        });
      }
    });
    this.balanceForm.controls.nextPaymentDate.valueChanges.subscribe((val) => {
      this.customDueDateSignal.set(val || '');
    });
  }

  switchMode(next: EntryMode): void {
    this.mode.set(next);
    this.errorText.set('');
    const bal = this.currentCardBalance();
    if (next === 'balance') {
      this.balanceForm.controls.newBalance.setValue(bal);
      this.targetBalanceSignal.set(bal);
      this.customDueEdited.set(false);
      this.balanceForm.controls.nextPaymentDate.setValue(this.autoGraceForBalanceDate(), {
        emitEvent: false,
      });
    }
  }

  submitTransaction(): void {
    this.errorText.set('');
    const current = this.card();
    if (!current) return;

    const amount = Number(this.txForm.controls.amount.value);
    if (!Number.isFinite(amount) || amount <= 0) {
      this.errorText.set(this.i18n.t('invalidAmount'));
      return;
    }

    const record = this.store.recordCardTransaction(
      current.id,
      this.txKind(),
      amount,
      this.txForm.controls.date.value,
      this.txForm.controls.note.value,
    );

    if (record) {
      this.notifications.pushToast(
        this.i18n.txKindLabel(record.kind),
        `${this.i18n.formatMoney(record.amount, record.currency)} · ${current.name}`,
        'success',
      );
      void this.router.navigate(['/']);
    }
  }

  submitSetBalance(): void {
    this.errorText.set('');
    const current = this.card();
    if (!current) return;

    const newCardBal = Number(this.balanceForm.controls.newBalance.value);
    const manualDue = this.customDueEdited()
      ? this.balanceForm.controls.nextPaymentDate.value
      : undefined;
    if (!Number.isFinite(newCardBal)) {
      this.errorText.set(this.i18n.t('invalidBalance'));
      return;
    }

    if (this.isSetup()) {
      const setupDue = manualDue || this.autoGraceForBalanceDate();
      this.store.updateCardSetup(current.id, newCardBal, setupDue);
      this.notifications.pushToast(this.i18n.t('toastSaved'), current.name, 'success');
      void this.router.navigate(['/']);
      return;
    }

    const dateChanged = Boolean(manualDue && manualDue !== current.nextPaymentDate);
    const record = this.store.setCardCurrentBalance(
      current.id,
      newCardBal,
      this.balanceForm.controls.date.value || this.store.todayIso(),
      this.balanceForm.controls.note.value,
      manualDue,
    );

    if (!record && !dateChanged) {
      this.errorText.set(this.i18n.t('diffBalanceRequired'));
      return;
    }

    this.notifications.pushToast(
      this.i18n.t('toastUpdated'),
      record
        ? `${this.i18n.txKindLabel(record.kind)} ${this.i18n.formatMoney(record.amount, record.currency)}`
        : current.name,
      'success',
    );
    void this.router.navigate(['/']);
  }
}
