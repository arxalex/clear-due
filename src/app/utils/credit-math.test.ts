import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addDaysIso,
  addMonthsIso,
  applyCardTransaction,
  applyCustomPaymentToCredit,
  applyPaymentToCredit,
  buildCardProgressBars,
  buildPayIn4Steps,
  buildScheduledPayments,
  calculateGraceEndDate,
  calculateGraceEndForSpendDate,
  calculateNextDateForDayOfMonth,
  computeCardDebt,
  computeSummary,
  diffDays,
  generateAlerts,
  getCardActiveBillingCycles,
  getCardAvailableBalance,
  getCardLimitPaidPercent,
  getCreditPaidPercent,
  getCurrentMonthActivity,
  getPaymentPrincipalAndInterest,
  getRemainingPaymentCount,
  reconcileCardBalance,
  removeCardBillingCycle,
  upsertCardBillingCycle,
} from './credit-math';
import { CreditItem, NotificationSettings } from '../models/credit';

const defaultSettings: NotificationSettings = {
  browserEnabled: true,
  leadDays: 5,
  notifyGracePeriods: true,
  notifyPayIn4: true,
  notifyInstallments: true,
  notifyMortgage: true,
};

// Card with 10,000 limit and 8,800 available card balance => owes 1,200 to bank
const sampleCard: CreditItem = {
  id: 'cc-1',
  type: 'credit_card',
  name: 'Monobank Black',
  provider: 'Monobank',
  cardBalance: 8800,
  balance: 1200,
  totalAmount: 10000,
  creditLimit: 10000,
  nextPaymentDate: '2026-12-30',
  nextPaymentAmount: 1200,
  gracePeriodMonths: 2,
  graceCutoffDay: 0,
  gracePeriodEndDate: '2026-12-30',
  apr: 0,
  createdAt: '2026-11-10',
};

test('computeCardDebt treats cardBalance=0 with limit=5000 as 5000 owed to bank', () => {
  assert.equal(computeCardDebt(5000, 0), 5000);
  assert.equal(computeCardDebt(5000, 3800), 1200);
  assert.equal(computeCardDebt(5000, 5000), 0);
  assert.equal(computeCardDebt(5000, 7200), 0); // own funds on top of limit
});

test('applyCardTransaction decreases available card balance on withdraw and increases on deposit', () => {
  const afterWithdraw = applyCardTransaction(sampleCard, 'withdraw', 145.5, '2026-12-28', 'Groceries');
  assert.equal(afterWithdraw.updated.cardBalance, 8654.5);
  assert.equal(afterWithdraw.updated.balance, 1345.5);
  assert.equal(afterWithdraw.appliedAmount, 145.5);

  const afterDeposit = applyCardTransaction(afterWithdraw.updated, 'deposit', 345.5, '2026-12-28', 'Repayment');
  assert.equal(afterDeposit.updated.cardBalance, 9000);
  assert.equal(afterDeposit.updated.balance, 1000);
  assert.equal(afterDeposit.appliedAmount, 345.5);
});

test('reconcileCardBalance auto-calculates withdraw when card balance drops and deposit when it rises', () => {
  // Card balance drops 8800 -> 8500 => 300 withdraw (debt increases 1200 -> 1500)
  const dropped = reconcileCardBalance(sampleCard, 8500);
  assert.equal(dropped.calculatedKind, 'withdraw');
  assert.equal(dropped.calculatedAmount, 300);
  assert.equal(dropped.updated.cardBalance, 8500);
  assert.equal(dropped.updated.balance, 1500);

  // Card balance rises 8800 -> 9200 => 400 deposit (debt decreases 1200 -> 800)
  const rose = reconcileCardBalance(sampleCard, 9200);
  assert.equal(rose.calculatedKind, 'deposit');
  assert.equal(rose.calculatedAmount, 400);
  assert.equal(rose.updated.cardBalance, 9200);
  assert.equal(rose.updated.balance, 800);

  const unchanged = reconcileCardBalance(sampleCard, 8800);
  assert.equal(unchanged.calculatedKind, null);
  assert.equal(unchanged.calculatedAmount, 0);
  assert.equal(getCardAvailableBalance(sampleCard), 8800);
});

test('card with cardBalance=0, limit=5000, due Dec 31 shows 5000 due in current month activity', () => {
  const maxedCard: CreditItem = {
    id: 'cc-max',
    type: 'credit_card',
    name: 'Mono 5k',
    provider: 'Monobank',
    creditLimit: 5000,
    totalAmount: 5000,
    cardBalance: 0,
    balance: computeCardDebt(5000, 0),
    nextPaymentDate: '2026-12-31',
    nextPaymentAmount: 5000,
    gracePeriodMonths: 2,
    graceCutoffDay: 0,
    gracePeriodEndDate: '2026-12-31',
    apr: 0,
    createdAt: '2026-12-28',
  };

  const activity = getCurrentMonthActivity([maxedCard], '2026-12-28', 5);
  assert.equal(activity.length, 1);
  assert.equal(activity[0].amount, 5000);
  assert.equal(activity[0].dueDate, '2026-12-31');

  const paid = applyPaymentToCredit(maxedCard, 5000, '2026-12-28');
  assert.equal(paid.updated.cardBalance, 5000);
  assert.equal(paid.updated.balance, 0);
});

test('buildPayIn4Steps defaults to 4 payments and supports custom count', () => {
  const steps4 = buildPayIn4Steps(100.01, '2026-12-01', 1, 14);
  assert.equal(steps4.length, 4);
  assert.equal(steps4[0].amount, 25);
  assert.equal(steps4[3].amount, 25.01);
  assert.equal(steps4[1].dueDate, '2026-12-15');

  const steps6 = buildPayIn4Steps(600, '2026-12-01', 2, 30, 6);
  assert.equal(steps6.length, 6);
  assert.equal(steps6.filter((s) => s.paid).length, 2);
  assert.equal(steps6[2].amount, 100);
});

test('applyPaymentToCredit advances split step and reduces remaining balance', () => {
  const steps = buildPayIn4Steps(400, '2026-12-01', 1, 14);
  const credit: CreditItem = {
    id: 'p4-1',
    type: 'pay_in_4',
    name: 'Headphones',
    provider: 'Rozetka',
    balance: 300,
    totalAmount: 400,
    nextPaymentDate: '2026-12-15',
    nextPaymentAmount: 100,
    apr: 0,
    createdAt: '2026-12-01',
    payIn4Steps: steps,
  };

  const { updated, appliedAmount } = applyPaymentToCredit(credit, 100, '2026-12-15');
  assert.equal(appliedAmount, 100);
  assert.equal(updated.balance, 200);
  assert.equal(updated.nextPaymentDate, '2026-12-29');
});

test('applyPaymentToCredit marks loan installment paid and clamps month-end date cleanly', () => {
  const credit: CreditItem = {
    id: 'inst-1',
    type: 'installment',
    name: 'Laptop Plan',
    provider: 'Apple',
    balance: 600,
    totalAmount: 1200,
    nextPaymentDate: '2027-01-31',
    nextPaymentAmount: 100,
    apr: 0,
    createdAt: '2026-07-01',
    totalInstallments: 12,
    paidInstallments: 6,
  };

  const { updated } = applyPaymentToCredit(credit, 100, '2027-01-31');
  assert.equal(updated.balance, 500);
  assert.equal(updated.paidInstallments, 7);
  assert.equal(updated.nextPaymentDate, '2027-02-28');
});

test('mortgage payment reduces principal after interest/escrow and decrements remaining months', () => {
  const mortgage: CreditItem = {
    id: 'mort-1',
    type: 'mortgage',
    name: 'Oak Street Home',
    provider: 'Bank',
    balance: 240000,
    totalAmount: 300000,
    nextPaymentDate: '2027-01-01',
    nextPaymentAmount: 2100,
    apr: 6,
    createdAt: '2022-01-01',
    paymentDayOfMonth: 1,
    remainingMonths: 280,
    totalMonths: 360,
    escrowAmount: 400,
  };

  const { updated } = applyPaymentToCredit(mortgage, 2100, '2027-01-01');
  assert.equal(updated.balance, 239500);
  assert.equal(updated.remainingMonths, 279);
  assert.equal(updated.nextPaymentDate, '2027-02-01');
});

test('computeSummary, alerts, and calculateGraceEndDate work accurately', () => {
  const today = '2026-12-28';
  const emptySummary = computeSummary([], [], today, 5);
  assert.equal(emptySummary.totalBalance, 0);
  assert.equal(emptySummary.activeCount, 0);
  assert.equal(emptySummary.dueThisMonth, 0);

  const scheduled = buildScheduledPayments([sampleCard], today, 5);
  assert.equal(scheduled.length, 1); // deduplicated when dueDate === graceEndDate & full debt
  const alerts = generateAlerts([sampleCard], today, defaultSettings);
  assert.equal(alerts.length, 1);

  const summary = computeSummary(
    [sampleCard],
    [
      {
        id: 't1',
        creditId: 'cc-1',
        creditName: 'Monobank Black',
        creditType: 'credit_card',
        kind: 'deposit',
        amount: 200,
        date: addDaysIso(today, -1),
        note: 'Deposit',
        balanceAfter: 8800,
        source: 'manual',
        createdAt: new Date().toISOString(),
      },
    ],
    today,
    5,
  );
  assert.equal(summary.creditCardBalance, 1200);
  assert.equal(summary.dueThisMonth, 1200);
  assert.equal(summary.paidThisMonth, 200);
  assert.equal(diffDays('2026-12-28', addMonthsIso('2026-12-28', 1)), 31);

  assert.equal(calculateGraceEndDate('2026-12-28', 2, 0), '2027-01-31');
  assert.equal(calculateGraceEndDate('2026-01-10', 2, 0), '2026-02-28');
  assert.equal(calculateGraceEndDate('2026-12-28', 2, 25), '2027-01-25');
  assert.equal(calculateGraceEndDate('2026-12-28', 1, 15), '2027-01-15');
});

test('computeSummary respects includeInPayTotal and includeInPayThisMonth independently', () => {
  const today = '2026-12-28';
  const mortgageExcludedFromTotal: CreditItem = {
    id: 'mort-ex',
    type: 'mortgage',
    name: 'Home Mortgage',
    provider: 'Bank',
    balance: 200000,
    totalAmount: 250000,
    nextPaymentDate: '2026-12-30',
    nextPaymentAmount: 1500,
    apr: 6,
    includeInPayTotal: false,
    includeInPayThisMonth: true,
    createdAt: '2025-01-01',
  };
  const cardExcludedFromMonth: CreditItem = {
    ...sampleCard,
    id: 'cc-ex-mo',
    includeInPayTotal: true,
    includeInPayThisMonth: false,
  };

  const summary = computeSummary([mortgageExcludedFromTotal, cardExcludedFromMonth], [], today, 5);
  // Only cardExcludedFromMonth (1200) counts in Pay total; mortgage (200000) is excluded
  assert.equal(summary.totalBalance, 1200);
  // Only mortgageExcludedFromTotal (1500) counts in Pay this month; card (1200) is excluded
  assert.equal(summary.dueThisMonth, 1500);
});

test('calculateNextDateForDayOfMonth resolves upcoming payment date with month-end clamping', () => {
  // Upcoming day in the same month
  assert.equal(calculateNextDateForDayOfMonth('2026-12-10', 15), '2026-12-15');
  // Same day counts as today
  assert.equal(calculateNextDateForDayOfMonth('2026-12-15', 15), '2026-12-15');
  // Passed day rolls into next month
  assert.equal(calculateNextDateForDayOfMonth('2026-12-29', 1), '2027-01-01');
  // Day 31 clamps cleanly to Feb 28 in non-leap year
  assert.equal(calculateNextDateForDayOfMonth('2026-02-01', 31), '2026-02-28');
});

test('getCardLimitPaidPercent calculates reversed limit paid percentage cleanly', () => {
  // 1000 owed out of 10000 limit => 90% limit paid (9000 available)
  assert.equal(
    getCardLimitPaidPercent({ ...sampleCard, creditLimit: 10000, cardBalance: 9000, balance: 1000 }),
    90,
  );
  // 9000 owed out of 10000 limit => 10% limit paid
  assert.equal(
    getCardLimitPaidPercent({ ...sampleCard, creditLimit: 10000, cardBalance: 1000, balance: 9000 }),
    10,
  );
  // 0 owed => 100% limit paid
  assert.equal(
    getCardLimitPaidPercent({ ...sampleCard, creditLimit: 10000, cardBalance: 10000, balance: 0 }),
    100,
  );
  // Full limit owed => 0% limit paid
  assert.equal(
    getCardLimitPaidPercent({ ...sampleCard, creditLimit: 10000, cardBalance: 0, balance: 10000 }),
    0,
  );
});

test('multi-month credit card billing cycles track separate grace deadlines and pay FIFO', () => {
  // Start with a fresh 10,000 limit card (Monobank style: 2-month grace, last day of month)
  const freshCard: CreditItem = {
    id: 'cc-multi',
    type: 'credit_card',
    name: 'Monobank Black',
    provider: '',
    creditLimit: 10000,
    totalAmount: 10000,
    cardBalance: 10000,
    balance: 0,
    nextPaymentDate: '2026-12-31',
    nextPaymentAmount: 0,
    gracePeriodMonths: 2,
    graceCutoffDay: 0,
    gracePeriodEndDate: '2026-12-31',
    apr: 0,
    createdAt: '2026-11-01',
  };

  assert.equal(calculateGraceEndForSpendDate('2026-11-15', 2, 0), '2026-12-31');
  assert.equal(calculateGraceEndForSpendDate('2026-12-20', 2, 0), '2027-01-31');
  assert.equal(calculateGraceEndForSpendDate('2026-11-15', 2, 25), '2026-12-25');
  assert.equal(calculateGraceEndForSpendDate('2026-12-20', 2, 25), '2027-01-25');

  // 1) Spend 3,000 in November -> due Dec 31
  const afterNov = applyCardTransaction(freshCard, 'withdraw', 3000, '2026-11-15', 'Nov spend').updated;
  assert.equal(afterNov.balance, 3000);
  assert.equal(afterNov.cardBalance, 7000);
  assert.equal(getCardActiveBillingCycles(afterNov).length, 1);
  assert.equal(getCardActiveBillingCycles(afterNov)[0].dueDate, '2026-12-31');
  assert.equal(getCardActiveBillingCycles(afterNov)[0].amount, 3000);

  // 2) Spend 2,000 in December -> creates second billing cycle due Jan 31
  const afterDec = applyCardTransaction(afterNov, 'withdraw', 2000, '2026-12-20', 'Dec spend').updated;
  const cycles = getCardActiveBillingCycles(afterDec);
  assert.equal(afterDec.balance, 5000);
  assert.equal(afterDec.cardBalance, 5000);
  assert.equal(cycles.length, 2);
  assert.equal(cycles[0].dueDate, '2026-12-31');
  assert.equal(cycles[0].amount, 3000);
  assert.equal(cycles[1].dueDate, '2027-01-31');
  assert.equal(cycles[1].amount, 2000);

  // Scheduled payments emits BOTH billing dates; December activity & Pay this mo only count Dec 31 (3,000)
  const scheduled = buildScheduledPayments([afterDec], '2026-12-29', 5);
  assert.equal(scheduled.length, 2);
  const decActivity = getCurrentMonthActivity([afterDec], '2026-12-29', 5);
  assert.equal(decActivity.length, 1);
  assert.equal(decActivity[0].amount, 3000);
  assert.equal(decActivity[0].dueDate, '2026-12-31');

  const summary = computeSummary([afterDec], [], '2026-12-29', 5);
  assert.equal(summary.dueThisMonth, 3000);
  assert.equal(summary.totalBalance, 5000);

  // 3) Deposit 3,500 -> FIFO clears Nov cycle (3,000) completely and reduces Dec cycle to 1,500
  const afterDeposit = applyCardTransaction(afterDec, 'deposit', 3500, '2026-12-29', 'Top up').updated;
  const remainingCycles = getCardActiveBillingCycles(afterDeposit);
  assert.equal(afterDeposit.balance, 1500);
  assert.equal(afterDeposit.cardBalance, 8500);
  assert.equal(remainingCycles.length, 1);
  assert.equal(remainingCycles[0].dueDate, '2027-01-31');
  assert.equal(remainingCycles[0].amount, 1500);
  assert.equal(afterDeposit.nextPaymentDate, '2027-01-31');

  // 4) Clicking Paid on specific cycleId pays just that cycle
  const paidNovOnly = applyPaymentToCredit(afterDec, 3000, '2026-12-29', undefined, cycles[0].id).updated;
  assert.equal(paidNovOnly.balance, 2000);
  assert.equal(getCardActiveBillingCycles(paidNovOnly).length, 1);
  assert.equal(getCardActiveBillingCycles(paidNovOnly)[0].dueDate, '2027-01-31');

  // 5) Manual upsert & remove billing cycles keep balance and cardBalance in sync
  const withFeb = upsertCardBillingCycle(paidNovOnly, '2027-02-28', 1000);
  assert.equal(withFeb.balance, 3000);
  assert.equal(withFeb.cardBalance, 7000);
  assert.equal(getCardActiveBillingCycles(withFeb).length, 2);

  const afterRemove = removeCardBillingCycle(withFeb, getCardActiveBillingCycles(withFeb)[1].id);
  assert.equal(afterRemove.balance, 2000);
  assert.equal(afterRemove.cardBalance, 8000);
});

test('buildCardProgressBars maps paid limit and grace periods onto 28 bars', () => {
  const card: CreditItem = {
    id: 'cc-bars',
    name: 'Monobank Black',
    provider: '',
    type: 'credit_card',
    totalAmount: 10000,
    creditLimit: 10000,
    cardBalance: 5000,
    balance: 5000,
    apr: 0,
    nextPaymentDate: '2026-12-31',
    nextPaymentAmount: 3000,
    gracePeriodMonths: 2,
    graceCutoffDay: 0,
    gracePeriodEndDate: '2026-12-31',
    billingCycles: [
      { id: 'cyc-nov', spendMonth: '2026-11', dueDate: '2026-12-31', amount: 3000 },
      { id: 'cyc-dec', spendMonth: '2026-12', dueDate: '2027-01-31', amount: 2000 },
    ],
    createdAt: '2026-11-01T00:00:00.000Z',
  };

  const bars = buildCardProgressBars(card, 28);
  assert.equal(bars.length, 28);
  const paidBars = bars.filter((b) => b.kind === 'paid').length;
  const novBars = bars.filter((b) => b.cycleId === 'cyc-nov').length;
  const decBars = bars.filter((b) => b.cycleId === 'cyc-dec').length;
  assert.equal(paidBars, 14);
  assert.equal(novBars, 8);
  assert.equal(decBars, 6);
  assert.equal(paidBars + novBars + decBars, 28);

  // Paid in full -> all 28 bars are paid
  const paidCard: CreditItem = { ...card, balance: 0, cardBalance: 10000, billingCycles: [] };
  const fullBars = buildCardProgressBars(paidCard, 28);
  assert.equal(fullBars.filter((b) => b.kind === 'paid').length, 28);

  // Very small grace period still gets at least 1 bar
  const tinyDebtCard: CreditItem = {
    ...card,
    balance: 50,
    cardBalance: 9950,
    billingCycles: [{ id: 'cyc-tiny', spendMonth: '2026-12', dueDate: '2027-01-31', amount: 50 }],
  };
  const tinyBars = buildCardProgressBars(tinyDebtCard, 28);
  assert.equal(tinyBars.filter((b) => b.kind === 'paid').length, 27);
  assert.equal(tinyBars.filter((b) => b.cycleId === 'cyc-tiny').length, 1);
});

test('getRemainingPaymentCount distinguishes multi-payment vs final-payment loans and mortgages', () => {
  const multiLoan: CreditItem = {
    id: 'loan-multi',
    name: 'Car Loan',
    provider: 'OldBank',
    type: 'installment',
    totalAmount: 12000,
    balance: 2000,
    nextPaymentDate: '2027-01-15',
    nextPaymentAmount: 1000,
    apr: 5,
    totalInstallments: 12,
    paidInstallments: 10,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
  assert.equal(getRemainingPaymentCount(multiLoan), 2);

  // Paying one installment leaves 1 payment remaining
  const oneLeftLoan = applyPaymentToCredit(multiLoan, 1000, '2026-12-29').updated;
  assert.equal(getRemainingPaymentCount(oneLeftLoan), 1);

  // Loan with balance <= nextPaymentAmount has 1 payment left even if schedule says 3 left
  const earlyFinalLoan: CreditItem = { ...multiLoan, balance: 850, paidInstallments: 9 };
  assert.equal(getRemainingPaymentCount(earlyFinalLoan), 1);

  // Mortgage with multiple remaining months
  const multiMortgage: CreditItem = {
    id: 'mort-multi',
    name: 'Apartment Mortgage',
    provider: 'OldBank',
    type: 'mortgage',
    totalAmount: 100000,
    balance: 40000,
    nextPaymentDate: '2027-01-10',
    nextPaymentAmount: 1500,
    apr: 6,
    totalMonths: 120,
    remainingMonths: 32,
    escrowAmount: 100,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
  assert.equal(getRemainingPaymentCount(multiMortgage), 32);

  // Mortgage on final month -> 1 payment left
  const finalMortgage: CreditItem = { ...multiMortgage, remainingMonths: 1, balance: 1200 };
  assert.equal(getRemainingPaymentCount(finalMortgage), 1);

  // Scheduled payments omit provider even if legacy item had one stored
  const scheduled = buildScheduledPayments([multiLoan, multiMortgage], '2026-12-29', 5);
  assert.equal(scheduled.some((item) => item.subtitle.includes('OldBank')), false);
});

test('computeSummary converts multi-currency credits and transactions into display currency', () => {
  const rates = { USD: 1, UAH: 40, EUR: 0.8 };
  const usdLoan: CreditItem = {
    id: 'c-usd',
    name: 'USD Loan',
    provider: '',
    currency: 'USD',
    type: 'installment',
    totalAmount: 1000,
    balance: 200,
    nextPaymentDate: '2026-12-30',
    nextPaymentAmount: 100,
    apr: 0,
    totalInstallments: 10,
    paidInstallments: 8,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
  const eurLoan: CreditItem = {
    id: 'c-eur',
    name: 'EUR Loan',
    provider: '',
    currency: 'EUR',
    type: 'installment',
    totalAmount: 800,
    balance: 160, // = 200 USD = 8000 UAH
    nextPaymentDate: '2026-12-31',
    nextPaymentAmount: 80, // = 100 USD = 4000 UAH
    apr: 0,
    totalInstallments: 10,
    paidInstallments: 8,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
  const uahCard: CreditItem = {
    id: 'c-uah',
    name: 'UAH Card',
    provider: '',
    currency: 'UAH',
    type: 'credit_card',
    totalAmount: 10000,
    creditLimit: 10000,
    cardBalance: 6000,
    balance: 4000, // = 100 USD = 80 EUR
    nextPaymentDate: '2026-12-31',
    nextPaymentAmount: 4000,
    apr: 0,
    billingCycles: [{ id: 'cyc-1', spendMonth: '2026-11', dueDate: '2026-12-31', amount: 4000 }],
    createdAt: '2026-01-01T00:00:00.000Z',
  };

  // Summary in USD: 200 + 200 + 100 = 500 total; dueThisMonth: 100 + 100 + 100 = 300
  const sumUsd = computeSummary([usdLoan, eurLoan, uahCard], [], '2026-12-29', 5, 'USD', rates);
  assert.equal(sumUsd.totalBalance, 500);
  assert.equal(sumUsd.dueThisMonth, 300);

  // Summary in UAH: 500 USD * 40 = 20,000 total; dueThisMonth: 300 USD * 40 = 12,000
  const sumUah = computeSummary([usdLoan, eurLoan, uahCard], [], '2026-12-29', 5, 'UAH', rates);
  assert.equal(sumUah.totalBalance, 20000);
  assert.equal(sumUah.dueThisMonth, 12000);

  // Summary in EUR: 500 USD * 0.8 = 400 total; dueThisMonth: 300 USD * 0.8 = 240
  const sumEur = computeSummary([usdLoan, eurLoan, uahCard], [], '2026-12-29', 5, 'EUR', rates);
  assert.equal(sumEur.totalBalance, 400);
  assert.equal(sumEur.dueThisMonth, 240);
});

test('applyCustomPaymentToCredit handles pay_in_4 FIFO, loan partial/full, and mortgage principal reduction', () => {
  // 1) Pay in Parts: $400 across 4 x $100 steps; custom payment of $140 marks step #1 paid and reduces step #2 to $60
  const split: CreditItem = {
    id: 'p4-custom',
    type: 'pay_in_4',
    name: 'Monitor',
    provider: '',
    balance: 400,
    totalAmount: 400,
    nextPaymentDate: '2026-12-15',
    nextPaymentAmount: 100,
    apr: 0,
    createdAt: '2026-12-01',
    payIn4Steps: buildPayIn4Steps(400, '2026-12-15', 0, 14, 4),
  };
  const splitAfter = applyCustomPaymentToCredit(split, 140, '2026-12-10', 'Early partial');
  assert.equal(splitAfter.appliedAmount, 140);
  assert.equal(splitAfter.note, 'Early partial');
  assert.equal(splitAfter.updated.balance, 260);
  assert.equal(splitAfter.updated.payIn4Steps![0].paid, true);
  assert.equal(splitAfter.updated.payIn4Steps![1].paid, false);
  assert.equal(splitAfter.updated.payIn4Steps![1].amount, 60);
  assert.equal(splitAfter.updated.nextPaymentAmount, 60);
  assert.equal(getCreditPaidPercent(splitAfter.updated), 35);

  // 2) Loan: $2,000 remaining of $4,000, $500 monthly; custom $1,600 reduces balance to $400 & clamps nextPaymentAmount
  const loan: CreditItem = {
    id: 'loan-custom',
    type: 'installment',
    name: 'Auto Loan',
    provider: '',
    balance: 2000,
    totalAmount: 4000,
    nextPaymentDate: '2027-01-15',
    nextPaymentAmount: 500,
    apr: 12,
    totalInstallments: 8,
    paidInstallments: 4,
    createdAt: '2026-06-01',
  };
  const loanAfter = applyCustomPaymentToCredit(loan, 1600, '2026-12-29');
  assert.equal(loanAfter.appliedAmount, 1600);
  assert.equal(loanAfter.updated.balance, 400);
  assert.equal(loanAfter.updated.nextPaymentAmount, 400);
  assert.equal(getRemainingPaymentCount(loanAfter.updated), 1);
  assert.equal(getCreditPaidPercent(loanAfter.updated), 90);

  // Full payoff on Loan
  const loanPaidOff = applyCustomPaymentToCredit(loanAfter.updated, 999, '2026-12-30');
  assert.equal(loanPaidOff.appliedAmount, 400);
  assert.equal(loanPaidOff.updated.balance, 0);
  assert.equal(loanPaidOff.updated.paidInstallments, 8);
  assert.equal(loanPaidOff.updated.nextPaymentAmount, 0);

  // 3) Mortgage: extra principal payment of $5,000 reduces balance directly
  const mortgage: CreditItem = {
    id: 'mort-custom',
    type: 'mortgage',
    name: 'City Flat',
    provider: '',
    balance: 100000,
    totalAmount: 120000,
    nextPaymentDate: '2027-01-01',
    nextPaymentAmount: 1200,
    apr: 6,
    escrowAmount: 100,
    totalMonths: 180,
    remainingMonths: 140,
    createdAt: '2024-01-01',
  };
  const mortAfter = applyCustomPaymentToCredit(mortgage, 5000, '2026-12-29', 'Extra principal');
  assert.equal(mortAfter.appliedAmount, 5000);
  assert.equal(mortAfter.updated.balance, 95000);
  assert.equal(mortAfter.updated.remainingMonths, 140);
  assert.equal(mortAfter.note, 'Extra principal');
});

test('getPaymentPrincipalAndInterest computes principal and interest for both loans and mortgages', () => {
  const loanWithApr: CreditItem = {
    id: 'loan-pi',
    type: 'installment',
    name: 'Car Loan',
    provider: '',
    balance: 10000,
    totalAmount: 15000,
    nextPaymentDate: '2027-01-15',
    nextPaymentAmount: 500,
    apr: 12, // 1% / mo = $100 interest, $400 principal
    totalInstallments: 36,
    paidInstallments: 10,
    createdAt: '2026-01-01',
  };
  const loanPi = getPaymentPrincipalAndInterest(loanWithApr);
  assert.deepEqual(loanPi, { principal: 400, interest: 100 });

  const zeroAprLoan: CreditItem = { ...loanWithApr, apr: 0 };
  assert.deepEqual(getPaymentPrincipalAndInterest(zeroAprLoan), { principal: 500, interest: 0 });

  const mortgage: CreditItem = {
    id: 'mort-pi',
    type: 'mortgage',
    name: 'Oak Home',
    provider: '',
    balance: 240000,
    totalAmount: 300000,
    nextPaymentDate: '2027-01-01',
    nextPaymentAmount: 2100,
    apr: 6, // 0.5%/mo = $1,200 interest; $400 escrow => $500 principal
    escrowAmount: 400,
    createdAt: '2022-01-01',
  };
  assert.deepEqual(getPaymentPrincipalAndInterest(mortgage), { principal: 500, interest: 1200 });

  // Non-loan/mortgage returns null
  assert.equal(getPaymentPrincipalAndInterest(sampleCard), null);
});

test('computeSummary calculates dueNextMonth across cards, split plans, loans, and mortgages', () => {
  const today = '2026-12-30'; // Next month is 2027-01
  const rates = { USD: 1, UAH: 40, EUR: 0.8 };

  const multiCycleCard: CreditItem = {
    id: 'cc-nm',
    type: 'credit_card',
    name: 'Card',
    provider: '',
    currency: 'USD',
    creditLimit: 5000,
    totalAmount: 5000,
    cardBalance: 4500,
    balance: 500,
    apr: 0,
    nextPaymentDate: '2026-12-31',
    nextPaymentAmount: 300,
    billingCycles: [
      { id: 'c-dec', spendMonth: '2026-11', dueDate: '2026-12-31', amount: 300 },
      { id: 'c-jan', spendMonth: '2026-12', dueDate: '2027-01-31', amount: 200 },
    ],
    createdAt: '2026-11-01',
  };

  // Loan due Dec 31 with $700 left and $500/mo -> $500 this mo, $200 left next mo
  const recurringLoan: CreditItem = {
    id: 'loan-nm',
    type: 'installment',
    name: 'Recurring Loan',
    provider: '',
    currency: 'USD',
    totalAmount: 2000,
    balance: 700,
    nextPaymentDate: '2026-12-31',
    nextPaymentAmount: 500,
    apr: 0,
    totalInstallments: 4,
    paidInstallments: 2,
    createdAt: '2026-09-01',
  };

  // Final-payment loan due Dec 31 -> $500 this mo, $0 next mo
  const finalLoan: CreditItem = {
    id: 'loan-final-nm',
    type: 'installment',
    name: 'Final Loan',
    provider: '',
    currency: 'USD',
    totalAmount: 2000,
    balance: 500,
    nextPaymentDate: '2026-12-31',
    nextPaymentAmount: 500,
    apr: 0,
    totalInstallments: 4,
    paidInstallments: 3,
    createdAt: '2026-09-01',
  };

  // Already paid Dec -> nextPaymentDate is Jan 15 in EUR (80 EUR = 100 USD)
  const janEurLoan: CreditItem = {
    id: 'loan-eur-jan',
    type: 'installment',
    name: 'EUR Loan',
    provider: '',
    currency: 'EUR',
    totalAmount: 800,
    balance: 320,
    nextPaymentDate: '2027-01-15',
    nextPaymentAmount: 80, // = 100 USD
    apr: 0,
    totalInstallments: 10,
    paidInstallments: 6,
    createdAt: '2026-06-01',
  };

  // Pay in Parts with 1 step in Dec ($100) and 2 steps in Jan ($100 + $100 = $200)
  const splitJan: CreditItem = {
    id: 'p4-nm',
    type: 'pay_in_4',
    name: 'Split',
    provider: '',
    currency: 'USD',
    totalAmount: 400,
    balance: 300,
    nextPaymentDate: '2026-12-31',
    nextPaymentAmount: 100,
    apr: 0,
    createdAt: '2026-12-01',
    payIn4Steps: [
      { index: 1, dueDate: '2026-12-15', amount: 100, paid: true },
      { index: 2, dueDate: '2026-12-31', amount: 100, paid: false },
      { index: 3, dueDate: '2027-01-14', amount: 100, paid: false },
      { index: 4, dueDate: '2027-01-28', amount: 100, paid: false },
    ],
  };

  // Credit excluded via includeInPayThisMonth: false must be omitted from BOTH dueThisMonth and dueNextMonth
  const excludedFromMonthly: CreditItem = {
    id: 'loan-excluded-mo',
    type: 'installment',
    name: 'Excluded Loan',
    provider: '',
    currency: 'USD',
    totalAmount: 3000,
    balance: 1500,
    nextPaymentDate: '2026-12-31',
    nextPaymentAmount: 500,
    apr: 0,
    totalInstallments: 6,
    paidInstallments: 3,
    includeInPayThisMonth: false,
    includeInPayTotal: true,
    createdAt: '2026-06-01',
  };

  const summary = computeSummary(
    [multiCycleCard, recurringLoan, finalLoan, janEurLoan, splitJan, excludedFromMonthly],
    [],
    today,
    5,
    'USD',
    rates,
  );

  // This mo: 300 (card) + 500 (recurringLoan) + 500 (finalLoan) + 100 (split) = 1400 (excludedFromMonthly omitted)
  assert.equal(summary.dueThisMonth, 1400);
  // Next mo: 200 (card Jan cycle) + 200 (recurringLoan remainder) + 0 (finalLoan) + 100 (janEurLoan) + 200 (split 2 Jan steps) = 700 (excludedFromMonthly omitted)
  assert.equal(summary.dueNextMonth, 700);
});






