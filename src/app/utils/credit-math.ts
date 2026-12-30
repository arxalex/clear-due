import {
  AppAlert,
  CardBillingCycle,
  CreditItem,
  CreditSummary,
  CreditType,
  CurrencyCode,
  NotificationSettings,
  PayIn4Step,
  ScheduledPayment,
  TransactionKind,
  TransactionRecord,
} from '../models/credit';
import { convertCurrency, ExchangeRatesMap, resolveCreditCurrency } from './currency-rates';

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  browserEnabled: false,
  leadDays: 5,
  notifyGracePeriods: true,
  notifyPayIn4: true,
  notifyInstallments: true,
  notifyMortgage: true,
};

export function toIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function parseIsoDate(iso: string): Date {
  const parts = iso.split('-').map(Number);
  return new Date(parts[0] || 2026, (parts[1] || 1) - 1, parts[2] || 1);
}

export function addDaysIso(iso: string, days: number): string {
  const d = parseIsoDate(iso);
  d.setDate(d.getDate() + days);
  return toIsoDate(d);
}

export function addMonthsIso(iso: string, months: number, preferredDay?: number): string {
  const d = parseIsoDate(iso);
  const targetDay = preferredDay ?? d.getDate();
  const targetMonthIndex = d.getMonth() + months;
  const result = new Date(d.getFullYear(), targetMonthIndex, 1);
  const lastDayOfMonth = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
  result.setDate(Math.min(targetDay, lastDayOfMonth));
  return toIsoDate(result);
}

/**
 * Calculates a credit card's penalty-free grace period cutoff date (YYYY-MM-DD)
 * from a reference date, grace length in months (default 2 = current + next month),
 * and cutoff day (0 = last day of month, 1..28 = specific day of month).
 */
export function calculateGraceEndDate(
  referenceIso: string,
  gracePeriodMonths = 2,
  graceCutoffDay = 0,
): string {
  const ref = parseIsoDate(referenceIso);
  const safeMonths = Math.max(1, Math.min(24, Math.round(gracePeriodMonths)));
  const safeDay = Math.max(0, Math.min(28, Math.round(graceCutoffDay)));

  let monthOffset = safeMonths - 1;
  const resolve = (offset: number): string => {
    const target = new Date(ref.getFullYear(), ref.getMonth() + offset, 1);
    const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
    target.setDate(safeDay === 0 ? lastDay : Math.min(safeDay, lastDay));
    return toIsoDate(target);
  };

  let candidate = resolve(monthOffset);
  if (diffDays(referenceIso, candidate) < 0) {
    monthOffset += 1;
    candidate = resolve(monthOffset);
  }
  return candidate;
}

/**
 * Computes the penalty-free deadline (YYYY-MM-DD) for a spending transaction on `spendDateIso`.
 * E.g. with 2-month grace & last-day cutoff: Nov spend -> Dec 31, Dec spend -> Jan 31.
 */
export function calculateGraceEndForSpendDate(
  spendDateIso: string,
  gracePeriodMonths = 2,
  graceCutoffDay = 0,
): string {
  return calculateGraceEndDate(spendDateIso, gracePeriodMonths, graceCutoffDay);
}

/**
 * Infers the spending month (YYYY-MM) for a given grace deadline based on gracePeriodMonths.
 */
export function inferSpendMonthForDueDate(dueDateIso: string, gracePeriodMonths = 2): string {
  const safeMonths = Math.max(1, Math.min(24, Math.round(gracePeriodMonths)));
  const offset = -(safeMonths - 1);
  return addMonthsIso(dueDateIso, offset).slice(0, 7);
}

export function normalizeCardBillingCycles(cycles: CardBillingCycle[]): CardBillingCycle[] {
  const byDue = new Map<string, CardBillingCycle>();
  for (const cycle of cycles) {
    const cleanAmt = roundMoney(Math.max(0, cycle.amount));
    if (cleanAmt <= 0 || !cycle.dueDate) continue;
    const existing = byDue.get(cycle.dueDate);
    if (existing) {
      existing.amount = roundMoney(existing.amount + cleanAmt);
    } else {
      byDue.set(cycle.dueDate, {
        id: cycle.id || `cyc-${cycle.dueDate}`,
        spendMonth: cycle.spendMonth || cycle.dueDate.slice(0, 7),
        dueDate: cycle.dueDate,
        amount: cleanAmt,
      });
    }
  }
  return Array.from(byDue.values()).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

/**
 * Returns active unpaid billing cycles for a credit card (sorted oldest dueDate first).
 * Backward-compatible: synthesizes a single cycle from legacy card fields when needed.
 */
export function getCardActiveBillingCycles(card: CreditItem): CardBillingCycle[] {
  if (card.type !== 'credit_card' || card.balance <= 0) return [];
  if (card.billingCycles && card.billingCycles.length > 0) {
    const active = normalizeCardBillingCycles(card.billingCycles);
    if (active.length > 0) return active;
  }
  const dueDate = card.gracePeriodEndDate || card.nextPaymentDate;
  return [
    {
      id: `cyc-${dueDate}`,
      spendMonth: inferSpendMonthForDueDate(dueDate, card.gracePeriodMonths ?? 2),
      dueDate,
      amount: roundMoney(card.balance),
    },
  ];
}

function addDebtToCycles(
  existingCycles: CardBillingCycle[],
  debtIncrease: number,
  spendDateIso: string,
  gracePeriodMonths = 2,
  graceCutoffDay = 0,
): CardBillingCycle[] {
  const cleanAdd = roundMoney(Math.max(0, debtIncrease));
  if (cleanAdd <= 0) return normalizeCardBillingCycles(existingCycles);
  const dueDate = calculateGraceEndForSpendDate(spendDateIso, gracePeriodMonths, graceCutoffDay);
  const spendMonth = spendDateIso.slice(0, 7);
  return normalizeCardBillingCycles([
    ...existingCycles,
    {
      id: `cyc-${dueDate}`,
      spendMonth,
      dueDate,
      amount: cleanAdd,
    },
  ]);
}

function payDownCyclesFifo(
  existingCycles: CardBillingCycle[],
  paymentAmount: number,
  targetCycleId?: string,
): CardBillingCycle[] {
  let remaining = roundMoney(Math.max(0, paymentAmount));
  if (remaining <= 0) return normalizeCardBillingCycles(existingCycles);

  const cloned = normalizeCardBillingCycles(existingCycles).map((c) => ({ ...c }));

  if (targetCycleId) {
    const target = cloned.find((c) => c.id === targetCycleId);
    if (target && remaining > 0) {
      const deduct = Math.min(target.amount, remaining);
      target.amount = roundMoney(target.amount - deduct);
      remaining = roundMoney(remaining - deduct);
    }
  }

  for (const cycle of cloned) {
    if (remaining <= 0) break;
    if (cycle.amount <= 0) continue;
    const deduct = Math.min(cycle.amount, remaining);
    cycle.amount = roundMoney(cycle.amount - deduct);
    remaining = roundMoney(remaining - deduct);
  }

  return normalizeCardBillingCycles(cloned);
}

function syncCardDerivedFromCycles(
  card: CreditItem,
  newCardBalance: number,
  newDebt: number,
  cycles: CardBillingCycle[],
  referenceIso?: string,
): CreditItem {
  const normalized = newDebt > 0 ? normalizeCardBillingCycles(cycles) : [];
  const earliest = normalized[0];
  const fallbackDue = referenceIso
    ? calculateGraceEndDate(referenceIso, card.gracePeriodMonths ?? 2, card.graceCutoffDay ?? 0)
    : card.nextPaymentDate;
  const nextDue = earliest ? earliest.dueDate : fallbackDue;
  const nextGraceEnd = earliest ? earliest.dueDate : fallbackDue;
  const nextAmount =
    newDebt <= 0
      ? 0
      : earliest
        ? earliest.amount
        : card.minimumPayment && card.minimumPayment > 0
          ? roundMoney(Math.min(card.minimumPayment, newDebt))
          : newDebt;

  return {
    ...card,
    cardBalance: newCardBalance,
    balance: newDebt,
    billingCycles: normalized,
    nextPaymentDate: nextDue,
    gracePeriodEndDate: nextGraceEnd,
    nextPaymentAmount: nextAmount,
  };
}

/**
 * Adds or updates a manual billing cycle on a credit card and keeps balance / cardBalance in sync.
 */
export function upsertCardBillingCycle(
  card: CreditItem,
  dueDateIso: string,
  amount: number,
  existingCycleId?: string,
): CreditItem {
  const cleanAmount = roundMoney(Math.max(0, amount));
  const limit = card.creditLimit ?? card.totalAmount;
  const baseCycles = getCardActiveBillingCycles(card).filter((c) => c.id !== existingCycleId);

  const nextCycles =
    cleanAmount > 0
      ? normalizeCardBillingCycles([
          ...baseCycles,
          {
            id: existingCycleId || `cyc-${dueDateIso}`,
            spendMonth: inferSpendMonthForDueDate(dueDateIso, card.gracePeriodMonths ?? 2),
            dueDate: dueDateIso,
            amount: cleanAmount,
          },
        ])
      : normalizeCardBillingCycles(baseCycles);

  const newDebt = roundMoney(nextCycles.reduce((sum, c) => sum + c.amount, 0));
  const newCardBalance = roundMoney(limit - newDebt);
  return syncCardDerivedFromCycles(card, newCardBalance, newDebt, nextCycles);
}

/**
 * Removes a billing cycle from a credit card and keeps balance / cardBalance in sync.
 */
export function removeCardBillingCycle(card: CreditItem, cycleId: string): CreditItem {
  const limit = card.creditLimit ?? card.totalAmount;
  const nextCycles = normalizeCardBillingCycles(
    getCardActiveBillingCycles(card).filter((c) => c.id !== cycleId),
  );
  const newDebt = roundMoney(nextCycles.reduce((sum, c) => sum + c.amount, 0));
  const newCardBalance = roundMoney(limit - newDebt);
  return syncCardDerivedFromCycles(card, newCardBalance, newDebt, nextCycles);
}

export interface CardProgressBarCell {
  index: number;
  kind: 'paid' | 'cycle';
  cycleId?: string;
  cycleIndex?: number;
}

/**
 * Maps a credit card's paid limit and active grace periods proportionally onto N segmented bars.
 * Paid limit occupies the left bars; each active grace period gets at least 1 colored bar on the right.
 */
export function buildCardProgressBars(card: CreditItem, totalBars = 28): CardProgressBarCell[] {
  const safeTotal = Math.max(1, Math.floor(totalBars));
  const limit = card.creditLimit ?? card.totalAmount;
  const cycles = card.type === 'credit_card' ? getCardActiveBillingCycles(card) : [];

  if (card.type !== 'credit_card' || limit <= 0 || card.balance <= 0 || cycles.length === 0) {
    return Array.from({ length: safeTotal }, (_, index) => ({ index, kind: 'paid' }));
  }

  const totalDebt = roundMoney(cycles.reduce((sum, c) => sum + c.amount, 0));
  if (totalDebt <= 0) {
    return Array.from({ length: safeTotal }, (_, index) => ({ index, kind: 'paid' }));
  }

  const available = Math.max(0, roundMoney(limit - totalDebt));
  let debtSlots: number;
  if (available <= 0 || cycles.length >= safeTotal) {
    debtSlots = safeTotal;
  } else {
    const rawDebtSlots = Math.round((totalDebt / limit) * safeTotal);
    debtSlots = Math.min(safeTotal - 1, Math.max(cycles.length, rawDebtSlots));
  }
  const paidSlots = safeTotal - debtSlots;

  const visibleCycles = cycles.slice(0, debtSlots);
  const counts = visibleCycles.map(() => 1);
  const remaining = debtSlots - visibleCycles.length;

  if (remaining > 0) {
    const visibleTotal = visibleCycles.reduce((sum, c) => sum + c.amount, 0) || 1;
    const exactExtras = visibleCycles.map((c) => (c.amount / visibleTotal) * remaining);
    const floorExtras = exactExtras.map((v) => Math.floor(v));
    let assigned = 0;
    for (let i = 0; i < floorExtras.length; i++) {
      counts[i] += floorExtras[i];
      assigned += floorExtras[i];
    }
    const leftovers = remaining - assigned;
    if (leftovers > 0) {
      const order = exactExtras
        .map((v, idx) => ({ idx, frac: v - floorExtras[idx] }))
        .sort((a, b) => b.frac - a.frac);
      for (let i = 0; i < leftovers; i++) {
        counts[order[i].idx] += 1;
      }
    }
  }

  const cells: CardProgressBarCell[] = [];
  for (let i = 0; i < paidSlots; i++) {
    cells.push({ index: cells.length, kind: 'paid' });
  }
  for (let cIdx = 0; cIdx < visibleCycles.length; cIdx++) {
    const cycle = visibleCycles[cIdx];
    for (let k = 0; k < counts[cIdx]; k++) {
      cells.push({
        index: cells.length,
        kind: 'cycle',
        cycleId: cycle.id,
        cycleIndex: cIdx,
      });
    }
  }

  return cells;
}

/**
 * Resolves the next upcoming payment date (YYYY-MM-DD) for a recurring day of month (1..31),
 * clamping to the last day of shorter months (e.g. day 31 -> Feb 28/29).
 */
export function calculateNextDateForDayOfMonth(
  referenceIso: string,
  paymentDayOfMonth: number,
): string {
  const ref = parseIsoDate(referenceIso);
  const safeDay = Math.max(1, Math.min(31, Math.round(paymentDayOfMonth)));

  const buildForMonthOffset = (offset: number): string => {
    const target = new Date(ref.getFullYear(), ref.getMonth() + offset, 1);
    const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
    target.setDate(Math.min(safeDay, lastDay));
    return toIsoDate(target);
  };

  const thisMonth = buildForMonthOffset(0);
  if (diffDays(referenceIso, thisMonth) >= 0) {
    return thisMonth;
  }
  return buildForMonthOffset(1);
}

export function getCardAvailableBalance(card: CreditItem): number {
  if (card.cardBalance !== undefined && Number.isFinite(card.cardBalance)) {
    return roundMoney(card.cardBalance);
  }
  const limit = card.creditLimit ?? card.totalAmount;
  return roundMoney(Math.max(0, limit - card.balance));
}

export function computeCardDebt(creditLimit: number, availableCardBalance: number): number {
  return roundMoney(Math.max(0, creditLimit - availableCardBalance));
}

export function getCardLimitPaidPercent(card: CreditItem): number {
  const limit = card.creditLimit ?? card.totalAmount;
  if (limit <= 0) return 0;
  const paid = Math.max(0, limit - card.balance);
  return Math.max(0, Math.min(100, Math.round((paid / limit) * 100)));
}

export function diffDays(fromIso: string, toIso: string): number {
  const a = parseIsoDate(fromIso);
  const b = parseIsoDate(toIso);
  const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((utcB - utcA) / 86_400_000);
}

export function isSameMonth(isoA: string, isoB: string): boolean {
  return isoA.slice(0, 7) === isoB.slice(0, 7);
}

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function buildPayIn4Steps(
  totalAmount: number,
  firstPaymentDate: string,
  paidCount = 1,
  intervalDays = 14,
  count = 4,
): PayIn4Step[] {
  const safeCount = Math.max(2, Math.min(36, Math.round(count)));
  const safePaid = Math.max(0, Math.min(safeCount - 1, Math.round(paidCount)));
  const baseInstallment = Math.floor((totalAmount / safeCount) * 100) / 100;
  const remainder = roundMoney(totalAmount - baseInstallment * safeCount);
  const steps: PayIn4Step[] = [];
  for (let i = 0; i < safeCount; i++) {
    const amount = i === safeCount - 1 ? roundMoney(baseInstallment + remainder) : baseInstallment;
    const paid = i < safePaid;
    steps.push({
      index: i + 1,
      dueDate: addDaysIso(firstPaymentDate, i * intervalDays),
      amount,
      paid,
      paidAt: paid ? addDaysIso(firstPaymentDate, i * intervalDays) : undefined,
    });
  }
  return steps;
}

export function computePayIn4Balance(steps: PayIn4Step[]): number {
  return roundMoney(steps.filter((s) => !s.paid).reduce((sum, s) => sum + s.amount, 0));
}

export function getNextUnpaidPayIn4Step(steps: PayIn4Step[]): PayIn4Step | undefined {
  return steps.find((s) => !s.paid);
}

/**
 * Applies a manual credit card withdraw (spend, decreases available card balance -> increases debt)
 * or deposit (top-up/repayment, increases available card balance -> decreases debt).
 */
export function applyCardTransaction(
  card: CreditItem,
  kind: 'withdraw' | 'deposit',
  amount: number,
  dateIso: string,
  note: string,
): { updated: CreditItem; delta: number; appliedAmount: number; note: string } {
  const cleanAmount = roundMoney(Math.max(0, amount));
  if (cleanAmount <= 0) {
    return { updated: card, delta: 0, appliedAmount: 0, note };
  }

  const limit = card.creditLimit ?? card.totalAmount;
  const prevCardBalance = getCardAvailableBalance(card);
  const prevDebt = computeCardDebt(limit, prevCardBalance);
  const newCardBalance =
    kind === 'withdraw'
      ? roundMoney(prevCardBalance - cleanAmount)
      : roundMoney(prevCardBalance + cleanAmount);
  const newDebt = computeCardDebt(limit, newCardBalance);
  const effectiveDate = dateIso || toIsoDate(new Date());

  let nextCycles = getCardActiveBillingCycles(card);
  if (kind === 'withdraw') {
    const debtIncrease = roundMoney(Math.max(0, newDebt - prevDebt));
    if (debtIncrease > 0) {
      nextCycles = addDebtToCycles(
        nextCycles,
        debtIncrease,
        effectiveDate,
        card.gracePeriodMonths ?? 2,
        card.graceCutoffDay ?? 0,
      );
    }
  } else {
    const debtReduction = roundMoney(Math.max(0, prevDebt - newDebt));
    if (debtReduction > 0) {
      nextCycles = payDownCyclesFifo(nextCycles, debtReduction);
    }
  }

  const updated = syncCardDerivedFromCycles(card, newCardBalance, newDebt, nextCycles, effectiveDate);

  return {
    updated,
    delta: kind === 'withdraw' ? -cleanAmount : cleanAmount,
    appliedAmount: cleanAmount,
    note: note.trim() || (kind === 'withdraw' ? 'Card withdrawal / purchase' : 'Card deposit / repayment'),
  };
}

/**
 * Sets a credit card's exact available balance shown in the bank app (e.g. 0 with 5000 limit = 5000 debt)
 * and automatically calculates the resulting withdraw (card balance decreased) or deposit (card balance increased).
 */
export function reconcileCardBalance(
  card: CreditItem,
  targetCardBalance: number,
  note = '',
  dateIso?: string,
): {
  updated: CreditItem;
  calculatedKind: 'withdraw' | 'deposit' | null;
  calculatedAmount: number;
  note: string;
} {
  const cleanTarget = roundMoney(targetCardBalance);
  const prevCardBalance = getCardAvailableBalance(card);
  const diff = roundMoney(cleanTarget - prevCardBalance);

  if (diff === 0) {
    return {
      updated: card,
      calculatedKind: null,
      calculatedAmount: 0,
      note: 'No balance change',
    };
  }

  const limit = card.creditLimit ?? card.totalAmount;
  const prevDebt = computeCardDebt(limit, prevCardBalance);
  const kind: 'withdraw' | 'deposit' = diff < 0 ? 'withdraw' : 'deposit';
  const amount = roundMoney(Math.abs(diff));
  const newDebt = computeCardDebt(limit, cleanTarget);
  const effectiveDate = dateIso || toIsoDate(new Date());

  let nextCycles = getCardActiveBillingCycles(card);
  if (kind === 'withdraw') {
    const debtIncrease = roundMoney(Math.max(0, newDebt - prevDebt));
    if (debtIncrease > 0) {
      nextCycles = addDebtToCycles(
        nextCycles,
        debtIncrease,
        effectiveDate,
        card.gracePeriodMonths ?? 2,
        card.graceCutoffDay ?? 0,
      );
    }
  } else {
    const debtReduction = roundMoney(Math.max(0, prevDebt - newDebt));
    if (debtReduction > 0) {
      nextCycles = payDownCyclesFifo(nextCycles, debtReduction);
    }
  }

  const updated = syncCardDerivedFromCycles(card, cleanTarget, newDebt, nextCycles, effectiveDate);

  return {
    updated,
    calculatedKind: kind,
    calculatedAmount: amount,
    note: note.trim() || `Balance updated (${prevCardBalance} → ${cleanTarget})`,
  };
}

export function applyPaymentToCredit(
  credit: CreditItem,
  amountPaid: number,
  paidOnIso: string,
  stepIndex?: number,
  cycleId?: string,
): { updated: CreditItem; appliedAmount: number; note: string } {
  if (credit.type === 'pay_in_4' && credit.payIn4Steps && credit.payIn4Steps.length > 0) {
    const targetStep =
      stepIndex !== undefined
        ? credit.payIn4Steps.find((s) => s.index === stepIndex && !s.paid)
        : credit.payIn4Steps.find((s) => !s.paid);

    if (!targetStep) {
      return { updated: credit, appliedAmount: 0, note: 'All 4 payments already completed' };
    }

    const updatedSteps = credit.payIn4Steps.map((s) =>
      s.index === targetStep.index ? { ...s, paid: true, paidAt: paidOnIso } : s,
    );
    const remainingBalance = computePayIn4Balance(updatedSteps);
    const nextUnpaid = getNextUnpaidPayIn4Step(updatedSteps);

    return {
      updated: {
        ...credit,
        payIn4Steps: updatedSteps,
        balance: remainingBalance,
        nextPaymentDate: nextUnpaid ? nextUnpaid.dueDate : targetStep.dueDate,
        nextPaymentAmount: nextUnpaid ? nextUnpaid.amount : 0,
      },
      appliedAmount: targetStep.amount,
      note: `${targetStep.index}/${updatedSteps.length}`,
    };
  }

  if (credit.type === 'installment') {
    const applied = roundMoney(Math.min(Math.max(amountPaid, 0), credit.balance));
    const newBalance = roundMoney(Math.max(0, credit.balance - applied));
    const total = credit.totalInstallments ?? 12;
    const paid = Math.min(total, (credit.paidInstallments ?? 0) + 1);
    const nextDate =
      newBalance > 0
        ? addMonthsIso(credit.nextPaymentDate, 1, credit.paymentDayOfMonth)
        : credit.nextPaymentDate;
    const nextAmount = newBalance > 0 ? roundMoney(Math.min(credit.nextPaymentAmount, newBalance)) : 0;

    return {
      updated: {
        ...credit,
        balance: newBalance,
        paidInstallments: paid,
        nextPaymentDate: nextDate,
        nextPaymentAmount: nextAmount,
      },
      appliedAmount: applied,
      note: `${paid}/${total}`,
    };
  }

  if (credit.type === 'mortgage') {
    const applied = roundMoney(Math.max(amountPaid, 0));
    const monthlyRate = credit.apr / 100 / 12;
    const estimatedInterest = credit.balance * monthlyRate;
    const escrow = credit.escrowAmount ?? 0;
    const principalReduction = Math.max(0, applied - escrow - estimatedInterest);
    const newBalance = roundMoney(Math.max(0, credit.balance - principalReduction));
    const remainingMonths = Math.max(0, (credit.remainingMonths ?? 1) - 1);
    const nextDate = addMonthsIso(credit.nextPaymentDate, 1, credit.paymentDayOfMonth);

    return {
      updated: {
        ...credit,
        balance: newBalance,
        remainingMonths,
        nextPaymentDate: nextDate,
      },
      appliedAmount: applied,
      note: `${remainingMonths} mo left`,
    };
  }

  // Credit card scheduled / billing cycle payment
  const limit = credit.creditLimit ?? credit.totalAmount;
  const prevCardBalance = getCardAvailableBalance(credit);
  const activeCycles = getCardActiveBillingCycles(credit);
  const targetCycle = cycleId ? activeCycles.find((c) => c.id === cycleId) : activeCycles[0];
  const desiredAmount = amountPaid > 0 ? amountPaid : (targetCycle?.amount ?? credit.balance);
  const applied = roundMoney(Math.min(Math.max(desiredAmount, 0), credit.balance));
  const newCardBalance = roundMoney(prevCardBalance + applied);
  const newDebt = computeCardDebt(limit, newCardBalance);
  const nextCycles = payDownCyclesFifo(activeCycles, applied, cycleId);
  const updated = syncCardDerivedFromCycles(credit, newCardBalance, newDebt, nextCycles, paidOnIso);

  return {
    updated,
    appliedAmount: applied,
    note:
      newDebt === 0
        ? 'Paid in full'
        : targetCycle
          ? `Grace cycle (${formatShortDate(targetCycle.dueDate)})`
          : 'Monthly payment',
  };
}

export function getRemainingPaymentCount(credit: CreditItem): number {
  if (credit.balance <= 0) return 0;

  if (credit.type === 'pay_in_4' && credit.payIn4Steps && credit.payIn4Steps.length > 0) {
    return credit.payIn4Steps.filter((s) => !s.paid).length;
  }

  if (credit.type === 'credit_card') {
    const cycles = getCardActiveBillingCycles(credit);
    return Math.max(1, cycles.length);
  }

  if (credit.type === 'installment') {
    if (credit.nextPaymentAmount > 0 && credit.balance <= credit.nextPaymentAmount) {
      return 1;
    }
    const bySchedule =
      credit.totalInstallments && credit.totalInstallments > 0
        ? credit.totalInstallments - (credit.paidInstallments ?? 0)
        : 0;
    if (bySchedule > 1) return bySchedule;
    if (credit.nextPaymentAmount > 0) {
      return Math.max(1, Math.ceil(credit.balance / credit.nextPaymentAmount));
    }
    return Math.max(1, bySchedule);
  }

  if (credit.type === 'mortgage') {
    if (credit.nextPaymentAmount > 0) {
      const monthlyInterest = credit.balance * (credit.apr / 100 / 12);
      const escrow = credit.escrowAmount ?? 0;
      const principalReduction = Math.max(0, credit.nextPaymentAmount - escrow - monthlyInterest);
      if (principalReduction >= credit.balance) {
        return 1;
      }
    }
    if (credit.remainingMonths !== undefined && credit.remainingMonths > 0) {
      return credit.remainingMonths;
    }
    if (credit.nextPaymentAmount > 0) {
      return Math.max(1, Math.ceil(credit.balance / credit.nextPaymentAmount));
    }
    return 1;
  }

  return 1;
}

export function applyCustomPaymentToCredit(
  credit: CreditItem,
  amountPaid: number,
  paidOnIso: string,
  customNote?: string,
): { updated: CreditItem; appliedAmount: number; note: string } {
  const cleanAmount = roundMoney(Math.max(0, amountPaid));
  if (cleanAmount <= 0 || credit.balance <= 0) {
    return { updated: credit, appliedAmount: 0, note: '' };
  }

  if (credit.type === 'credit_card') {
    const res = applyPaymentToCredit(credit, cleanAmount, paidOnIso);
    return {
      ...res,
      note: customNote?.trim() || res.note,
    };
  }

  const applied = roundMoney(Math.min(cleanAmount, credit.balance));

  if (credit.type === 'pay_in_4' && credit.payIn4Steps && credit.payIn4Steps.length > 0) {
    let remaining = applied;
    const updatedSteps = credit.payIn4Steps.map((step) => {
      if (step.paid || remaining <= 0) return step;
      if (remaining >= step.amount - 0.005) {
        remaining = roundMoney(Math.max(0, remaining - step.amount));
        return { ...step, paid: true, paidAt: paidOnIso };
      }
      const reducedAmount = roundMoney(Math.max(0, step.amount - remaining));
      remaining = 0;
      return { ...step, amount: reducedAmount };
    });

    const remainingBalance = computePayIn4Balance(updatedSteps);
    const nextUnpaid = getNextUnpaidPayIn4Step(updatedSteps);

    return {
      updated: {
        ...credit,
        payIn4Steps: updatedSteps,
        balance: remainingBalance,
        nextPaymentDate: nextUnpaid ? nextUnpaid.dueDate : credit.nextPaymentDate,
        nextPaymentAmount: nextUnpaid ? nextUnpaid.amount : 0,
      },
      appliedAmount: applied,
      note: customNote?.trim() || (remainingBalance === 0 ? 'Paid in full' : 'Custom payment'),
    };
  }

  if (credit.type === 'installment') {
    const newBalance = roundMoney(Math.max(0, credit.balance - applied));
    const total = credit.totalInstallments ?? 12;
    const paidInstallments = newBalance === 0 ? total : (credit.paidInstallments ?? 0);
    const nextAmount = newBalance > 0 ? roundMoney(Math.min(credit.nextPaymentAmount, newBalance)) : 0;

    return {
      updated: {
        ...credit,
        balance: newBalance,
        paidInstallments,
        nextPaymentAmount: nextAmount,
      },
      appliedAmount: applied,
      note: customNote?.trim() || (newBalance === 0 ? 'Paid in full' : 'Custom payment'),
    };
  }

  if (credit.type === 'mortgage') {
    const newBalance = roundMoney(Math.max(0, credit.balance - applied));
    const remainingMonths = newBalance === 0 ? 0 : (credit.remainingMonths ?? 1);
    const nextAmount = newBalance === 0 ? 0 : credit.nextPaymentAmount;

    return {
      updated: {
        ...credit,
        balance: newBalance,
        remainingMonths,
        nextPaymentAmount: nextAmount,
      },
      appliedAmount: applied,
      note: customNote?.trim() || (newBalance === 0 ? 'Paid in full' : 'Custom payment'),
    };
  }

  return applyPaymentToCredit(credit, applied, paidOnIso);
}

export function getPaymentPrincipalAndInterest(
  credit: CreditItem,
): { principal: number; interest: number } | null {
  if (credit.type !== 'mortgage' && credit.type !== 'installment') {
    return null;
  }
  if (credit.balance <= 0) {
    return { principal: 0, interest: 0 };
  }
  const payment = credit.nextPaymentAmount > 0 ? credit.nextPaymentAmount : credit.balance;
  const interest = roundMoney(Math.max(0, credit.balance * ((credit.apr ?? 0) / 100 / 12)));
  const escrow = credit.type === 'mortgage' ? (credit.escrowAmount ?? 0) : 0;
  const principal = roundMoney(Math.min(credit.balance, Math.max(0, payment - escrow - interest)));
  return { principal, interest };
}

export function getCreditPaidPercent(credit: CreditItem): number {
  if (credit.type === 'credit_card') {
    return getCardLimitPaidPercent(credit);
  }
  const balancePct =
    credit.totalAmount > 0
      ? Math.max(0, Math.min(100, Math.round(((credit.totalAmount - credit.balance) / credit.totalAmount) * 100)))
      : 0;

  if (credit.type === 'pay_in_4') {
    if (credit.totalAmount > 0) return balancePct;
    if (credit.payIn4Steps && credit.payIn4Steps.length > 0) {
      const paid = credit.payIn4Steps.filter((s) => s.paid).length;
      return Math.max(0, Math.min(100, Math.round((paid / credit.payIn4Steps.length) * 100)));
    }
    return 0;
  }

  if (credit.type === 'installment') {
    const stepPct =
      credit.totalInstallments && credit.totalInstallments > 0
        ? Math.max(0, Math.min(100, Math.round(((credit.paidInstallments ?? 0) / credit.totalInstallments) * 100)))
        : 0;
    return credit.totalAmount > 0 ? Math.max(stepPct, balancePct) : stepPct;
  }

  return balancePct;
}

export function buildScheduledPayments(
  credits: CreditItem[],
  todayIso: string,
  leadDays = 5,
): ScheduledPayment[] {
  const items: ScheduledPayment[] = [];

  for (const credit of credits) {
    if (credit.balance <= 0) continue;

    if (credit.type === 'pay_in_4' && credit.payIn4Steps) {
      const totalSteps = credit.payIn4Steps.length;
      for (const step of credit.payIn4Steps) {
        if (step.paid) continue;
        const days = diffDays(todayIso, step.dueDate);
        items.push({
          id: `${credit.id}-p4-${step.index}`,
          creditId: credit.id,
          creditName: credit.name,
          provider: '',
          creditType: credit.type,
          dueDate: step.dueDate,
          amount: step.amount,
          currency: credit.currency,
          kind: 'payment',
          daysUntil: days,
          status: days < 0 ? 'overdue' : days <= leadDays ? 'due_soon' : 'upcoming',
          subtitle: `${step.index}/${totalSteps}`,
          stepIndex: step.index,
        });
      }
      continue;
    }

    if (credit.type === 'credit_card') {
      const cycles = getCardActiveBillingCycles(credit);
      for (const cycle of cycles) {
        const days = diffDays(todayIso, cycle.dueDate);
        items.push({
          id: `${credit.id}-cyc-${cycle.id}`,
          creditId: credit.id,
          creditName: credit.name,
          provider: '',
          creditType: credit.type,
          dueDate: cycle.dueDate,
          amount: cycle.amount,
          currency: credit.currency,
          kind: 'payment',
          daysUntil: days,
          status: days < 0 ? 'overdue' : days <= leadDays ? 'due_soon' : 'upcoming',
          subtitle: `Grace deadline · ${cycle.spendMonth}`,
          cycleId: cycle.id,
        });
      }
      continue;
    }

    const daysUntilPayment = diffDays(todayIso, credit.nextPaymentDate);
    let subtitle = '';
    if (credit.type === 'installment' && credit.totalInstallments) {
      const nextNum = Math.min(credit.totalInstallments, (credit.paidInstallments ?? 0) + 1);
      subtitle = `Installment ${nextNum}/${credit.totalInstallments}`;
    } else if (credit.type === 'mortgage') {
      subtitle = 'Monthly mortgage';
    }

    items.push({
      id: `${credit.id}-due`,
      creditId: credit.id,
      creditName: credit.name,
      provider: '',
      creditType: credit.type,
      dueDate: credit.nextPaymentDate,
      amount: credit.nextPaymentAmount,
      currency: credit.currency,
      kind: 'payment',
      daysUntil: daysUntilPayment,
      status: daysUntilPayment < 0 ? 'overdue' : daysUntilPayment <= leadDays ? 'due_soon' : 'upcoming',
      subtitle,
    });
  }

  return items.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || b.amount - a.amount);
}

/**
 * Returns scheduled payment obligations and penalty-free cutoffs due in the
 * current calendar month (plus any still-overdue items from earlier).
 */
export function getCurrentMonthActivity(
  credits: CreditItem[],
  todayIso: string,
  leadDays = 5,
): ScheduledPayment[] {
  const scheduled = buildScheduledPayments(credits, todayIso, leadDays);
  const currentMonthPrefix = todayIso.slice(0, 7);
  return scheduled.filter(
    (item) => item.daysUntil < 0 || item.dueDate.slice(0, 7) === currentMonthPrefix,
  );
}

export function generateAlerts(
  credits: CreditItem[],
  todayIso: string,
  settings: NotificationSettings,
  readAlertIds = new Set<string>(),
): AppAlert[] {
  const scheduled = buildScheduledPayments(credits, todayIso, settings.leadDays);
  const alerts: AppAlert[] = [];

  for (const item of scheduled) {
    if ((item.kind === 'grace_end' || item.creditType === 'credit_card') && !settings.notifyGracePeriods) continue;
    if (item.creditType === 'pay_in_4' && !settings.notifyPayIn4) continue;
    if (item.creditType === 'installment' && !settings.notifyInstallments) continue;
    if (item.creditType === 'mortgage' && !settings.notifyMortgage) continue;

    const graceLead = Math.max(settings.leadDays + 2, 5);
    const threshold = item.kind === 'grace_end' || item.creditType === 'credit_card' ? graceLead : settings.leadDays;

    if (item.daysUntil < 0) {
      const id = `alert-overdue-${item.id}-${item.dueDate}`;
      alerts.push({
        id,
        creditId: item.creditId,
        title: `${item.creditName} is overdue`,
        message:
          item.kind === 'grace_end'
            ? `Penalty-free period ended ${Math.abs(item.daysUntil)}d ago. Full balance: ${formatCurrency(item.amount)}.`
            : `Payment of ${formatCurrency(item.amount)} was due ${Math.abs(item.daysUntil)}d ago (${formatShortDate(item.dueDate)}).`,
        severity: 'urgent',
        dueDate: item.dueDate,
        daysUntil: item.daysUntil,
        kind: 'overdue',
        read: readAlertIds.has(id),
      });
    } else if (item.daysUntil <= threshold) {
      const id = `alert-soon-${item.id}-${item.dueDate}`;
      const dayLabel =
        item.daysUntil === 0 ? 'today' : item.daysUntil === 1 ? 'tomorrow' : `in ${item.daysUntil} days`;
      alerts.push({
        id,
        creditId: item.creditId,
        title:
          item.kind === 'grace_end'
            ? `${item.creditName}: penalty-free ends ${dayLabel}`
            : `${item.creditName} due ${dayLabel}`,
        message:
          item.kind === 'grace_end'
            ? `Pay ${formatCurrency(item.amount)} by ${formatShortDate(item.dueDate)} to keep 0% penalty-free status.`
            : `${formatCurrency(item.amount)} scheduled on ${formatShortDate(item.dueDate)} (${item.subtitle}).`,
        severity: item.daysUntil <= 2 ? 'urgent' : 'warning',
        dueDate: item.dueDate,
        daysUntil: item.daysUntil,
        kind: item.kind === 'grace_end' ? 'grace_expiring' : 'due_soon',
        read: readAlertIds.has(id),
      });
    }
  }

  return alerts.sort((a, b) => a.daysUntil - b.daysUntil);
}

export function computeSummary(
  credits: CreditItem[],
  transactions: TransactionRecord[],
  todayIso: string,
  leadDays = 5,
  displayCurrency?: CurrencyCode,
  rates?: ExchangeRatesMap,
): CreditSummary {
  const toDisplay = (amount: number, sourceCurrency?: CurrencyCode): number => {
    if (!displayCurrency || !rates) return amount;
    const from = resolveCreditCurrency(sourceCurrency, displayCurrency);
    return convertCurrency(amount, from, displayCurrency, rates);
  };

  const byType: Record<CreditType, { count: number; balance: number }> = {
    credit_card: { count: 0, balance: 0 },
    pay_in_4: { count: 0, balance: 0 },
    installment: { count: 0, balance: 0 },
    mortgage: { count: 0, balance: 0 },
  };

  let totalBalance = 0;
  let activeCount = 0;
  const creditById = new Map<string, CreditItem>();

  for (const credit of credits) {
    creditById.set(credit.id, credit);
    if (credit.balance > 0) {
      activeCount++;
      const convertedBal = toDisplay(credit.balance, credit.currency);
      if (credit.includeInPayTotal !== false) {
        totalBalance = roundMoney(totalBalance + convertedBal);
      }
      byType[credit.type].count += 1;
      byType[credit.type].balance = roundMoney(byType[credit.type].balance + convertedBal);
    }
  }

  const scheduled = buildScheduledPayments(credits, todayIso, leadDays);
  const monthActivity = getCurrentMonthActivity(credits, todayIso, leadDays);

  const dueThisMonth = roundMoney(
    monthActivity
      .filter((item) => {
        if (item.kind !== 'payment') return false;
        const credit = creditById.get(item.creditId);
        return credit ? credit.includeInPayThisMonth !== false : true;
      })
      .reduce((sum, item) => sum + toDisplay(item.amount, item.currency), 0),
  );

  const nextMonthPrefix = addMonthsIso(`${todayIso.slice(0, 7)}-01`, 1, 1).slice(0, 7);
  const currentMonthPrefix = todayIso.slice(0, 7);

  let dueNextMonthRaw = 0;
  for (const credit of credits) {
    if (credit.balance <= 0 || credit.includeInPayThisMonth === false) continue;

    if (credit.type === 'credit_card') {
      const cycles = getCardActiveBillingCycles(credit);
      for (const cycle of cycles) {
        if (cycle.dueDate.slice(0, 7) === nextMonthPrefix) {
          dueNextMonthRaw += toDisplay(cycle.amount, credit.currency);
        }
      }
      continue;
    }

    if (credit.type === 'pay_in_4' && credit.payIn4Steps && credit.payIn4Steps.length > 0) {
      for (const step of credit.payIn4Steps) {
        if (!step.paid && step.dueDate.slice(0, 7) === nextMonthPrefix) {
          dueNextMonthRaw += toDisplay(step.amount, credit.currency);
        }
      }
      continue;
    }

    const duePrefix = credit.nextPaymentDate.slice(0, 7);
    if (duePrefix === nextMonthPrefix) {
      const amt =
        credit.type === 'installment'
          ? roundMoney(Math.min(credit.nextPaymentAmount, credit.balance))
          : credit.nextPaymentAmount;
      dueNextMonthRaw += toDisplay(amt, credit.currency);
    } else if (duePrefix <= currentMonthPrefix && getRemainingPaymentCount(credit) > 1) {
      if (credit.type === 'installment') {
        const appliedThisMonth = roundMoney(Math.min(credit.nextPaymentAmount, credit.balance));
        const remainingForNextMonth = roundMoney(Math.max(0, credit.balance - appliedThisMonth));
        if (remainingForNextMonth > 0) {
          const nextAmt = roundMoney(Math.min(credit.nextPaymentAmount, remainingForNextMonth));
          dueNextMonthRaw += toDisplay(nextAmt, credit.currency);
        }
      } else if (credit.type === 'mortgage') {
        dueNextMonthRaw += toDisplay(credit.nextPaymentAmount, credit.currency);
      }
    }
  }
  const dueNextMonth = roundMoney(dueNextMonthRaw);

  const paidThisMonth = roundMoney(
    transactions
      .filter((tx) => tx.kind !== 'withdraw' && isSameMonth(tx.date, todayIso))
      .reduce((sum, tx) => {
        const credit = creditById.get(tx.creditId);
        return sum + toDisplay(tx.amount, tx.currency ?? credit?.currency);
      }, 0),
  );

  const dueWithin30Days = roundMoney(
    scheduled
      .filter((item) => item.kind === 'payment' && item.daysUntil >= -30 && item.daysUntil <= 30)
      .reduce((sum, item) => sum + toDisplay(item.amount, item.currency), 0),
  );
  const overdueCount = scheduled.filter((item) => item.kind === 'payment' && item.daysUntil < 0).length;
  const graceEndingSoonCount = scheduled.filter(
    (item) => item.kind === 'grace_end' && item.daysUntil >= 0 && item.daysUntil <= 10,
  ).length;

  return {
    totalBalance,
    creditCardBalance: byType.credit_card.balance,
    dueThisMonth,
    dueNextMonth,
    paidThisMonth,
    dueWithin30Days,
    activeCount,
    overdueCount,
    graceEndingSoonCount,
    byType,
  };
}

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function formatShortDate(iso: string): string {
  const d = parseIsoDate(iso);
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
  }).format(d);
}

export function formatMonthYear(iso: string): string {
  const d = parseIsoDate(iso);
  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    year: 'numeric',
  }).format(d);
}

export function formatCountdown(daysUntil: number): string {
  if (daysUntil < 0) return `${Math.abs(daysUntil)}d overdue`;
  if (daysUntil === 0) return 'Due today';
  if (daysUntil === 1) return 'Due tomorrow';
  return `In ${daysUntil} days`;
}

export function getCreditTypeLabel(type: CreditType): string {
  switch (type) {
    case 'credit_card':
      return 'Credit Card';
    case 'pay_in_4':
      return 'Pay in 4';
    case 'installment':
      return 'Installment';
    case 'mortgage':
      return 'Mortgage';
  }
}

export function getTransactionKindLabel(kind: TransactionKind): string {
  switch (kind) {
    case 'withdraw':
      return 'Withdraw';
    case 'deposit':
      return 'Deposit';
    case 'payment':
      return 'Payment';
  }
}
