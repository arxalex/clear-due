import { isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, inject, signal } from '@angular/core';
import { CreditType, CurrencyCode, TransactionKind } from '../models/credit';
import { detectBrowserLocaleDefaults } from '../utils/locale-detect';

export type { CurrencyCode };
export type AppLang = 'en' | 'uk';

const LANG_KEY = 'cleardue_lang_v1';
const CURRENCY_KEY = 'cleardue_currency_v1';

const DICT: Record<AppLang, Record<string, string>> = {
  en: {
    appName: 'ClearDue',
    home: 'Home',
    back: 'Back',
    add: 'Add',
    save: 'Save',
    cancel: 'Cancel',
    edit: 'Edit',
    delete: 'Delete',
    confirm: 'Confirm',
    paid: 'Paid',
    payNextPayment: 'Pay next payment',
    pay: 'Pay',
    payFull: 'Pay full',
    done: 'Done',
    all: 'All',
    today: 'Today',
    search: 'Search...',
    close: 'Close',
    gotIt: 'Got it',

    // Credit types
    type_credit_card: 'Credit Card',
    type_pay_in_4: 'Pay in Parts',
    type_installment: 'Loan',
    type_mortgage: 'Mortgage',

    // Transaction kinds
    tx_withdraw: 'Withdraw',
    tx_deposit: 'Deposit',
    tx_payment: 'Payment',

    // Home Stats
    payThisMonth: 'Pay this mo',
    payNextMonth: 'Pay next mo',
    payTotal: 'Pay total',
    dueThisMonth: 'Due in {month}',
    paidThisMonth: 'Paid in {month}',
    cards: 'Cards',
    totalDebt: 'Total',
    overdueCount: '{n} overdue',
    leftCount: '{n} left',
    activeCount: '{n} active',

    // Home Sections
    monthActivity: '{month} Activity',
    noActivityEmpty: 'No credits yet',
    allClearMonth: 'All paid for {month}',
    creditCards: 'Credit Cards',
    noCardsEmpty: 'No credit cards',
    addCard: 'Add card',
    transaction: 'Transaction',
    setBalance: 'Set balance',
    graceDaysLeft: '{n}d grace left',
    graceEnded: 'Grace ended {n}d ago',
    graceCutoff: 'Grace cutoff',
    dueLabel: 'Due {date}',
    limitOf: 'of {limit}',
    minLabel: 'min {amt}',

    // Navigation Hub
    navAddCredit: 'Add Credit',
    navAllCredits: 'All Credits',
    navTransactions: 'Transactions',
    navCalendar: 'Calendar',
    navSettings: 'Settings',
    navInstallApp: 'Install App',

    // Add Picker & Editor
    addCreditTitle: 'Add Credit',
    editCreditTitle: 'Edit {type}',
    newCreditTitle: 'New {type}',
    notFound: 'Not found',
    nameLabel: 'Name *',
    cardNameLabel: 'Card name *',
    providerLabel: 'Bank / Provider *',
    balanceLabel: 'Balance *',
    leftLabel: 'Left *',
    limitLabel: 'Credit limit *',
    totalAmountLabel: 'Total amount *',
    monthlyPayLabel: 'Monthly payment *',
    minPayLabel: 'Min payment *',
    nextDueLabel: 'Next payment date *',
    paymentDayLabel: 'Payment day *',
    firstPayLabel: 'First payment date *',
    graceSection: 'Penalty-Free Period',
    advancedLabel: 'Advanced',
    graceMonthsLabel: 'Grace period (up to, mo)',
    graceCutoffDayLabel: 'Grace end day',
    lastDayOfMonth: 'Last day of month',
    dayOfMonthOption: 'Day {n}',
    next: 'Next',
    skip: 'Skip',
    graceDaysLabel: 'Grace days',
    graceEndLabel: 'Grace end date',
    aprLabel: 'APR (%)',
    paymentsCountLabel: 'Payments count',
    paidCountLabel: 'Already paid',
    intervalDaysLabel: 'Interval (days)',
    totalMonthsLabel: 'Total months',
    remainingMonthsLabel: 'Months left',
    originalLoanLabel: 'Original loan *',
    escrowLabel: 'Escrow',
    notesLabel: 'Notes',
    includeInPayThisMonth: 'Include in Pay this mo',
    includeInPayTotal: 'Include in Pay total',
    requiredError: 'Fill in required fields (*)',
    amountError: 'Amount must be greater than 0',
    deleteCredit: 'Delete',
    confirmDelete: 'Confirm delete',

    // Card Transaction / Balance Sync
    currentBalance: 'Card balance',
    oweBank: 'Owe bank',
    onCardLabel: 'On card: {bal} / {limit}',
    noDebt: 'No debt',
    addTransaction: 'Add Transaction',
    setCurrentBalance: 'Set Balance',
    withdrawBtn: 'Withdraw',
    depositBtn: 'Deposit',
    amountLabel: 'Amount *',
    dateLabel: 'Date *',
    notePlaceholder: 'Merchant or note',
    newBalanceLabel: 'Card balance *',
    updatedBalance: 'New card balance',
    autoCalculated: 'Auto-calculated',
    autoWithdraw: '-{amt} withdraw',
    autoDeposit: '+{amt} deposit',
    noChange: 'Same as current balance',
    saveWithdraw: 'Save Withdraw',
    saveDeposit: 'Save Deposit',
    updateBalance: 'Update Balance',
    recentOnCard: 'Recent',
    noTxYet: 'No transactions',
    invalidAmount: 'Enter amount > 0',
    invalidBalance: 'Enter a valid number',
    diffBalanceRequired: 'Enter a different balance',

    // Tooltips
    tipCardBalance: 'Available balance shown on your card. Example: 0 with a 5,000 limit means you owe 5,000 to the bank; 5,000 means 0 owed.',
    tipCardLimit: 'Total credit limit granted by your bank.',
    tipGraceMonths: 'Length of the 0% grace period (e.g. 2 months = current + next month).',
    tipGraceDay: 'Day of the month when the interest-free grace period ends (usually last day of month or 25th).',
    tipApr: 'Annual interest rate (%). Leave 0 for interest-free plans.',
    tipNextDue: 'Date by which you should pay to avoid interest or late fees.',
    tipPaymentDay: 'Day of the month your recurring payment is due (clamps to month end for shorter months).',
    tipSplitCount: 'Total number of equal parts (default 4).',
    tipSplitInterval: 'Days between each scheduled payment (e.g. 30 for monthly, 14 for biweekly).',
    tipEscrow: 'Optional monthly insurance or property tax included in your mortgage payment.',
    tipIncludeMonth: 'Count this credit in the Pay this mo and Pay next mo figures on the home screen.',
    tipIncludeTotal: 'Count this credit balance in the Pay total figure on the home screen.',
    tipCreditCurrency: 'Currency for this credit. Summary and statistics convert automatically using current exchange rates.',

    // All Credits
    allCreditsTitle: 'All Credits',
    noCreditsMatch: 'No credits',
    resetFilters: 'Reset',
    stepsPaid: '{paid}/{total} paid',
    principalPaid: '{pct}% paid',
    paidInFull: 'Paid off',

    // Credit Detail Page
    paidOffLabel: 'Paid off',
    creditUsedLabel: 'Limit paid',
    paidAmountShort: '{amt} paid',
    leftAmountShort: '{amt} left',
    principalEst: 'Principal',
    interestEst: 'Interest',
    remainingLabel: 'Remaining',
    paidTotalLabel: 'Paid so far',
    nextPartLabel: 'Next payment',
    creditLimitShort: 'Credit limit',
    aprDisplay: '{apr}% APR',
    graceActiveTitle: '0% grace period active',
    graceExpiredTitle: 'Grace period ended',
    graceSummaryBody: 'Pay {amt} by {date} to stay interest-free.',
    paymentSummaryTitle: 'Next scheduled payment',
    paymentSummaryBody: '{amt} due on {date}.',
    allPaidSummaryTitle: 'Paid in full',
    allPaidSummaryBody: 'No remaining balance on this credit.',
    billingPeriodsTitle: 'Grace periods',
    addBillingPeriod: 'Add period',
    graceDeadlineLabel: 'Grace deadline',
    moreBillingDates: '+{n} more',
    spendMonthLabel: '{month} spend',
    dueDateLabel: 'Due date',
    payPeriodModalTitle: 'Select grace period to pay',
    payAllPeriods: 'Pay all periods',
    payAllPeriodsSub: '{n} grace periods',
    markSelectedPaid: 'Mark paid · {amt}',
    payAllConfirm: 'Pay all · {amt}',
    customAmount: 'Custom amount',
    payCustomTitle: 'Pay custom amount',
    remainingAfterLabel: 'Remaining after',
    payAmountConfirm: 'Pay · {amt}',
    customPaymentNote: 'Custom payment',
    maxAmountError: 'Cannot exceed remaining balance',

    // Transactions
    transactionsTitle: 'Transactions',
    allAccounts: 'All accounts',
    allTime: 'All time',
    thisMonth: 'This month',
    last30Days: '30 days',
    withdrawalsTotal: 'Withdrawals',
    depositsTotal: 'Deposits & Paid',
    netChange: 'Net',
    sourceSync: 'Auto-sync',
    sourceManual: 'Manual',
    sourceScheduled: 'Scheduled',
    balanceAfter: 'Bal {amt}',

    // Calendar
    calendarTitle: 'Calendar',
    showAll: 'Show all',
    legendDue: 'Due',
    legendGrace: 'Grace end',
    legendOverdue: 'Overdue',
    noEventsDate: 'No payments on this date',

    // Settings
    settingsTitle: 'Settings',
    languageLabel: 'Language',
    currencyLabel: 'Currency',
    currencyHint: 'Default for new credits & summary totals',
    refreshRates: 'Refresh exchange rates',
    alertsSection: 'Alerts',
    unreadCount: '{n} unread',
    markAllRead: 'Read all',
    testAlert: 'Test alert',
    noAlerts: 'No active alerts',
    markRead: 'Read',
    browserAlerts: 'Browser notifications',
    enable: 'Enable',
    enabled: 'On',
    paused: 'Off',
    blocked: 'Blocked',
    unsupported: 'In-app only',
    leadDaysLabel: 'Remind before',
    alertGrace: 'Grace cutoffs',
    alertSplit: 'Pay in Parts',
    alertInstallment: 'Loans',
    alertMortgage: 'Mortgage',
    localDataSection: 'Local Data',
    exportJson: 'Export JSON',
    importJson: 'Import JSON',
    clearAll: 'Clear all',
    confirmClear: 'Confirm clear',
    pwaInstallSection: 'App Install',
    pwaInstalled: 'Installed',
    offlineBanner: 'Offline — local data active',
    installTitle: 'Install ClearDue',
    iosStep1: 'Tap Share in Safari',
    iosStep2: 'Tap Add to Home Screen',
    desktopStep1: 'Open browser menu or address bar install icon',
    desktopStep2: 'Choose Install ClearDue',
    footerTagline: 'Private · Stored locally on your device',

    // Countdowns
    overdueDays: '{n}d overdue',
    dueToday: 'Today',
    dueTomorrow: 'Tomorrow',
    inDays: 'In {n}d',

    // Toasts
    toastPaid: 'Paid',
    toastSaved: 'Saved',
    toastUpdated: 'Updated',
    toastDeleted: 'Deleted',
    toastExported: 'Backup saved',
    toastCleared: 'Local data cleared',
    toastTestAlert: 'Test alert sent',
  },
  uk: {
    appName: 'ClearDue',
    home: 'Головна',
    back: 'Назад',
    add: 'Додати',
    save: 'Зберегти',
    cancel: 'Скасувати',
    edit: 'Змінити',
    delete: 'Видалити',
    confirm: 'Підтвердити',
    paid: 'Сплачено',
    payNextPayment: 'Сплатити наступний платіж',
    pay: 'Сплатити',
    payFull: 'Закрити',
    done: 'Готово',
    all: 'Усі',
    today: 'Сьогодні',
    search: 'Пошук...',
    close: 'Закрити',
    gotIt: 'Зрозуміло',

    // Credit types
    type_credit_card: 'Кредитна картка',
    type_pay_in_4: 'Оплата частинами',
    type_installment: 'Кредит',
    type_mortgage: 'Іпотека',

    // Transaction kinds
    tx_withdraw: 'Списання',
    tx_deposit: 'Поповнення',
    tx_payment: 'Платіж',

    // Home Stats
    payThisMonth: 'До сплати за місяць',
    payNextMonth: 'До сплати наступного міс.',
    payTotal: 'Усього до сплати',
    dueThisMonth: 'До сплати ({month})',
    paidThisMonth: 'Сплачено ({month})',
    cards: 'Картки',
    totalDebt: 'Усього',
    overdueCount: '{n} прострочено',
    leftCount: 'Залишилось {n}',
    activeCount: 'Активних: {n}',

    // Home Sections
    monthActivity: 'Платежі — {month}',
    noActivityEmpty: 'Немає кредитів',
    allClearMonth: 'Усе сплачено за {month}',
    creditCards: 'Кредитні картки',
    noCardsEmpty: 'Немає карток',
    addCard: 'Додати картку',
    transaction: 'Транзакція',
    setBalance: 'Баланс',
    graceDaysLeft: 'Пільговий: {n} дн.',
    graceEnded: 'Пільговий минув {n} дн.',
    graceCutoff: 'Кінець пільгового',
    dueLabel: 'До {date}',
    limitOf: 'з {limit}',
    minLabel: 'мін. {amt}',

    // Navigation Hub
    navAddCredit: 'Додати кредит',
    navAllCredits: 'Усі кредити',
    navTransactions: 'Транзакції',
    navCalendar: 'Календар',
    navSettings: 'Налаштування',
    navInstallApp: 'Встановити додаток',

    // Add Picker & Editor
    addCreditTitle: 'Додати кредит',
    editCreditTitle: 'Редагувати: {type}',
    newCreditTitle: 'Новий: {type}',
    notFound: 'Не знайдено',
    nameLabel: 'Назва *',
    cardNameLabel: 'Назва картки *',
    providerLabel: 'Банк / Сервіс *',
    balanceLabel: 'Поточний баланс *',
    leftLabel: 'Залишок *',
    limitLabel: 'Кредитний ліміт *',
    totalAmountLabel: 'Загальна сума *',
    monthlyPayLabel: 'Щомісячний платіж *',
    minPayLabel: 'Мін. платіж *',
    nextDueLabel: 'Наступна дата сплати *',
    paymentDayLabel: 'День сплати *',
    firstPayLabel: 'Дата першого платежу *',
    graceSection: 'Пільговий період (без %)',
    advancedLabel: 'Додатково',
    graceMonthsLabel: 'Пільговий період (до, міс.)',
    graceCutoffDayLabel: 'Кінець пільгового',
    lastDayOfMonth: 'Останній день місяця',
    dayOfMonthOption: '{n}-го числа',
    next: 'Далі',
    skip: 'Пропустити',
    graceDaysLabel: 'Днів пільгового',
    graceEndLabel: 'Кінець пільгового',
    aprLabel: 'Ставка (%)',
    paymentsCountLabel: 'Кількість платежів',
    paidCountLabel: 'Вже сплачено',
    intervalDaysLabel: 'Інтервал (днів)',
    totalMonthsLabel: 'Усього місяців',
    remainingMonthsLabel: 'Залишилось міс.',
    originalLoanLabel: 'Початкова сума *',
    escrowLabel: 'Страхування / інше',
    notesLabel: 'Нотатка',
    includeInPayThisMonth: 'Враховувати в «За місяць»',
    includeInPayTotal: 'Враховувати в «Усього»',
    requiredError: 'Заповніть обовʼязкові поля (*)',
    amountError: 'Сума має бути більшою за 0',
    deleteCredit: 'Видалити',
    confirmDelete: 'Підтвердити видалення',

    // Card Transaction / Balance Sync
    currentBalance: 'На картці',
    oweBank: 'Борг банку',
    onCardLabel: 'На картці: {bal} / {limit}',
    noDebt: 'Без боргу',
    addTransaction: 'Транзакція',
    setCurrentBalance: 'Задати баланс',
    withdrawBtn: 'Списання',
    depositBtn: 'Поповнення',
    amountLabel: 'Сума *',
    dateLabel: 'Дата *',
    notePlaceholder: 'Коментар або магазин',
    newBalanceLabel: 'Баланс на картці *',
    updatedBalance: 'Новий баланс картки',
    autoCalculated: 'Авторозрахунок',
    autoWithdraw: '-{amt} списання',
    autoDeposit: '+{amt} поповнення',
    noChange: 'Без змін',
    saveWithdraw: 'Зберегти списання',
    saveDeposit: 'Зберегти поповнення',
    updateBalance: 'Оновити баланс',
    recentOnCard: 'Останні',
    noTxYet: 'Немає транзакцій',
    invalidAmount: 'Введіть суму > 0',
    invalidBalance: 'Введіть коректне число',
    diffBalanceRequired: 'Введіть інший баланс',

    // Tooltips
    tipCardBalance: 'Доступний баланс на картці в банку. Наприклад: 0 при ліміті 5 000 = борг банку 5 000; 5 000 = борг 0.',
    tipCardLimit: 'Загальний кредитний ліміт, наданий банком.',
    tipGraceMonths: 'Тривалість пільгового періоду без % (напр., 2 міс. = поточний + наступний місяць).',
    tipGraceDay: 'День місяця, коли закінчується пільговий період (зазвичай останній день місяця або 25-те).',
    tipApr: 'Річна відсоткова ставка (%). Залиште 0 для умов без відсотків.',
    tipNextDue: 'Дата, до якої потрібно внести платіж без відсотків або штрафів.',
    tipPaymentDay: 'День місяця, коли потрібно вносити щомісячний платіж (у коротших місяцях переноситься на останній день).',
    tipSplitCount: 'Загальна кількість рівних платежів (за замовчуванням 4).',
    tipSplitInterval: 'Кількість днів між платежами (напр., 30 — раз на місяць, 14 — раз на 2 тижні).',
    tipEscrow: 'Необовʼязковий щомісячний платіж за страхування чи податки у складі іпотеки.',
    tipIncludeMonth: 'Включати цей кредит у суми «За місяць» і «Наступного міс.» на головному екрані.',
    tipIncludeTotal: 'Включати залишок цього кредиту в суму «Усього до сплати» на головному екрані.',
    tipCreditCurrency: 'Валюта цього кредиту. Підсумки та статистика автоматично конвертуються за поточним курсом.',

    // All Credits
    allCreditsTitle: 'Усі кредити',
    noCreditsMatch: 'Нічого не знайдено',
    resetFilters: 'Скинути',
    stepsPaid: 'Сплачено {paid}/{total}',
    principalPaid: '{pct}% погашено',
    paidInFull: 'Погашено',

    // Credit Detail Page
    paidOffLabel: 'Погашено',
    creditUsedLabel: 'Погашено ліміту',
    paidAmountShort: 'Сплачено {amt}',
    leftAmountShort: 'Залишилось {amt}',
    principalEst: 'Тіло кредиту',
    interestEst: 'Відсотки',
    remainingLabel: 'Залишок',
    paidTotalLabel: 'Вже сплачено',
    nextPartLabel: 'Наступний платіж',
    creditLimitShort: 'Кредитний ліміт',
    aprDisplay: '{apr}% річних',
    graceActiveTitle: 'Діє пільговий період 0%',
    graceExpiredTitle: 'Пільговий період минув',
    graceSummaryBody: 'Сплатіть {amt} до {date}, щоб зберегти 0%.',
    paymentSummaryTitle: 'Наступний платіж',
    paymentSummaryBody: '{amt} до {date}.',
    allPaidSummaryTitle: 'Повністю погашено',
    allPaidSummaryBody: 'Заборгованості за цим кредитом немає.',
    billingPeriodsTitle: 'Пільгові періоди',
    addBillingPeriod: 'Додати період',
    graceDeadlineLabel: 'Кінець пільгового',
    moreBillingDates: '+{n} ще',
    spendMonthLabel: 'Витрати · {month}',
    dueDateLabel: 'Дата сплати',
    payPeriodModalTitle: 'Оберіть пільговий період',
    payAllPeriods: 'Сплатити всі періоди',
    payAllPeriodsSub: 'Пільгових періодів: {n}',
    markSelectedPaid: 'Сплачено · {amt}',
    payAllConfirm: 'Сплатити все · {amt}',
    customAmount: 'Інша сума',
    payCustomTitle: 'Сплатити іншу суму',
    remainingAfterLabel: 'Залишок після',
    payAmountConfirm: 'Сплатити · {amt}',
    customPaymentNote: 'Довільний платіж',
    maxAmountError: 'Не може перевищувати залишок',

    // Transactions
    transactionsTitle: 'Транзакції',
    allAccounts: 'Усі рахунки',
    allTime: 'За весь час',
    thisMonth: 'Цей місяць',
    last30Days: '30 днів',
    withdrawalsTotal: 'Списання',
    depositsTotal: 'Поповнення / Сплати',
    netChange: 'Різниця',
    sourceSync: 'Автобаланс',
    sourceManual: 'Вручну',
    sourceScheduled: 'За графіком',
    balanceAfter: 'Бал. {amt}',

    // Calendar
    calendarTitle: 'Календар',
    showAll: 'Показати всі',
    legendDue: 'Платіж',
    legendGrace: 'Пільговий',
    legendOverdue: 'Прострочено',
    noEventsDate: 'Немає платежів на цю дату',

    // Settings
    settingsTitle: 'Налаштування',
    languageLabel: 'Мова',
    currencyLabel: 'Валюта',
    currencyHint: 'За замовчуванням для нових кредитів і підсумків',
    refreshRates: 'Оновити курс валют',
    alertsSection: 'Сповіщення',
    unreadCount: 'Нових: {n}',
    markAllRead: 'Прочитати всі',
    testAlert: 'Тест',
    noAlerts: 'Немає сповіщень',
    markRead: 'Ок',
    browserAlerts: 'Push-сповіщення браузера',
    enable: 'Увімкнути',
    enabled: 'Увімк.',
    paused: 'Вимк.',
    blocked: 'Заблоковано',
    unsupported: 'Тільки в додатку',
    leadDaysLabel: 'Нагадувати за',
    alertGrace: 'Пільговий період',
    alertSplit: 'Оплата частинами',
    alertInstallment: 'Кредит',
    alertMortgage: 'Іпотека',
    localDataSection: 'Локальні дані',
    exportJson: 'Експорт JSON',
    importJson: 'Імпорт JSON',
    clearAll: 'Очистити все',
    confirmClear: 'Точно очистити',
    pwaInstallSection: 'Додаток (PWA)',
    pwaInstalled: 'Встановлено',
    offlineBanner: 'Офлайн — дані збережено локально',
    installTitle: 'Встановити ClearDue',
    iosStep1: 'Натисніть «Поділитися» у Safari',
    iosStep2: 'Оберіть «На початковий екран»',
    desktopStep1: 'Відкрийте меню браузера або іконку встановлення',
    desktopStep2: 'Натисніть «Встановити ClearDue»',
    footerTagline: 'Приватно · Зберігається локально на пристрої',

    // Countdowns
    overdueDays: 'Прострочено {n} дн.',
    dueToday: 'Сьогодні',
    dueTomorrow: 'Завтра',
    inDays: 'Через {n} дн.',

    // Toasts
    toastPaid: 'Сплачено',
    toastSaved: 'Збережено',
    toastUpdated: 'Оновлено',
    toastDeleted: 'Видалено',
    toastExported: 'Резервну копію збережено',
    toastCleared: 'Дані очищено',
    toastTestAlert: 'Тестове сповіщення',
  },
};

@Injectable({ providedIn: 'root' })
export class I18n {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly isBrowser = isPlatformBrowser(this.platformId);

  readonly lang = signal<AppLang>('en');
  readonly currency = signal<CurrencyCode>('USD');

  constructor() {
    if (this.isBrowser) {
      const browserLangs =
        Array.isArray(window.navigator.languages) && window.navigator.languages.length > 0
          ? window.navigator.languages
          : window.navigator.language
            ? [window.navigator.language]
            : [];
      let timeZone = '';
      try {
        timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
      } catch {
        timeZone = '';
      }
      const detected = detectBrowserLocaleDefaults(browserLangs, timeZone);

      const savedLang = window.localStorage.getItem(LANG_KEY);
      if (savedLang === 'uk' || savedLang === 'en') {
        this.lang.set(savedLang);
      } else {
        this.lang.set(detected.lang);
      }

      const savedCurr = window.localStorage.getItem(CURRENCY_KEY);
      if (savedCurr === 'UAH' || savedCurr === 'USD' || savedCurr === 'EUR') {
        this.currency.set(savedCurr);
      } else {
        this.currency.set(detected.currency);
      }

      document.documentElement.lang = this.lang();
    }
  }

  setLang(next: AppLang): void {
    this.lang.set(next);
    if (this.isBrowser) {
      window.localStorage.setItem(LANG_KEY, next);
      document.documentElement.lang = next;
    }
  }

  setCurrency(next: CurrencyCode): void {
    this.currency.set(next);
    if (this.isBrowser) {
      window.localStorage.setItem(CURRENCY_KEY, next);
    }
  }

  locale(): string {
    return this.lang() === 'uk' ? 'uk-UA' : 'en-US';
  }

  t(key: string, params?: Record<string, string | number>): string {
    const table = DICT[this.lang()];
    let text = table[key] ?? DICT.en[key] ?? key;
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        text = text.replace(`{${k}}`, String(v));
      }
    }
    return text;
  }

  typeLabel(type: CreditType): string {
    return this.t(`type_${type}`);
  }

  txKindLabel(kind: TransactionKind): string {
    return this.t(`tx_${kind}`);
  }

  formatMoney(amount: number, currencyOverride?: CurrencyCode): string {
    return new Intl.NumberFormat(this.locale(), {
      style: 'currency',
      currency: currencyOverride ?? this.currency(),
      minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(amount);
  }

  formatShortDate(iso: string): string {
    const parts = iso.split('-').map(Number);
    const d = new Date(parts[0] || 2026, (parts[1] || 1) - 1, parts[2] || 1);
    return new Intl.DateTimeFormat(this.locale(), {
      month: 'short',
      day: 'numeric',
    }).format(d);
  }

  formatFullDate(iso: string): string {
    const parts = iso.split('-').map(Number);
    const d = new Date(parts[0] || 2026, (parts[1] || 1) - 1, parts[2] || 1);
    return new Intl.DateTimeFormat(this.locale(), {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(d);
  }

  formatMonthName(iso: string): string {
    const parts = iso.split('-').map(Number);
    const d = new Date(parts[0] || 2026, (parts[1] || 1) - 1, 1);
    const formatted = new Intl.DateTimeFormat(this.locale(), { month: 'long' }).format(d);
    return formatted.charAt(0).toUpperCase() + formatted.slice(1);
  }

  formatMonthYear(year: number, month: number): string {
    const formatted = new Intl.DateTimeFormat(this.locale(), {
      month: 'long',
      year: 'numeric',
    }).format(new Date(year, month, 1));
    return formatted.charAt(0).toUpperCase() + formatted.slice(1);
  }

  formatCountdown(daysUntil: number): string {
    if (daysUntil < 0) return this.t('overdueDays', { n: Math.abs(daysUntil) });
    if (daysUntil === 0) return this.t('dueToday');
    if (daysUntil === 1) return this.t('dueTomorrow');
    return this.t('inDays', { n: daysUntil });
  }
}
