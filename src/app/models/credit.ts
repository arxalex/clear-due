export type CurrencyCode = 'USD' | 'UAH' | 'EUR';

export const SUPPORTED_CURRENCIES: readonly CurrencyCode[] = ['USD', 'UAH', 'EUR'] as const;

export type CreditType = 'credit_card' | 'pay_in_4' | 'installment' | 'mortgage';

export type TransactionKind = 'withdraw' | 'deposit' | 'payment';

export interface PayIn4Step {
  index: number;
  dueDate: string; // YYYY-MM-DD
  amount: number;
  paid: boolean;
  paidAt?: string;
}

export interface CardBillingCycle {
  id: string;
  spendMonth: string; // YYYY-MM (spending month this grace deadline belongs to)
  dueDate: string; // YYYY-MM-DD (penalty-free grace deadline)
  amount: number; // Remaining unpaid amount due by dueDate
}

export interface CreditItem {
  id: string;
  type: CreditType;
  name: string;
  provider: string;
  currency?: CurrencyCode;
  balance: number;
  totalAmount: number;
  nextPaymentDate: string; // YYYY-MM-DD
  nextPaymentAmount: number;
  apr: number;
  notes?: string;
  includeInPayTotal?: boolean;
  includeInPayThisMonth?: boolean;
  createdAt: string;

  // Credit Card penalty-free / grace period
  creditLimit?: number;
  cardBalance?: number; // Available balance shown on card (0 with 5000 limit = 5000 debt)
  statementDay?: number;
  gracePeriodDays?: number;
  gracePeriodMonths?: number;
  graceCutoffDay?: number; // 0 = last day of month, 1-28 = specific day
  gracePeriodEndDate?: string; // YYYY-MM-DD (earliest active grace deadline)
  billingCycles?: CardBillingCycle[]; // Monthly grace-period billing cycles
  minimumPayment?: number;

  // Pay in 4
  payIn4Steps?: PayIn4Step[];

  // Installment plan
  totalInstallments?: number;
  paidInstallments?: number;

  // Mortgage
  paymentDayOfMonth?: number;
  remainingMonths?: number;
  totalMonths?: number;
  escrowAmount?: number;
}

export interface TransactionRecord {
  id: string;
  creditId: string;
  creditName: string;
  creditType: CreditType;
  kind: TransactionKind;
  amount: number;
  currency?: CurrencyCode;
  date: string; // YYYY-MM-DD
  note: string;
  balanceAfter: number;
  source: 'manual' | 'balance_sync' | 'monthly_payment';
  createdAt: string; // ISO timestamp
}

export interface ScheduledPayment {
  id: string;
  creditId: string;
  creditName: string;
  provider: string;
  creditType: CreditType;
  dueDate: string; // YYYY-MM-DD
  amount: number;
  currency?: CurrencyCode;
  kind: 'payment' | 'grace_end';
  daysUntil: number;
  status: 'overdue' | 'due_soon' | 'upcoming';
  subtitle: string;
  stepIndex?: number;
  cycleId?: string;
}

export interface AppAlert {
  id: string;
  creditId: string;
  title: string;
  message: string;
  severity: 'urgent' | 'warning' | 'info';
  dueDate: string;
  daysUntil: number;
  kind: 'overdue' | 'due_soon' | 'grace_expiring' | 'test';
  read: boolean;
}

export interface NotificationSettings {
  browserEnabled: boolean;
  leadDays: number;
  notifyGracePeriods: boolean;
  notifyPayIn4: boolean;
  notifyInstallments: boolean;
  notifyMortgage: boolean;
}

export interface CreditSummary {
  totalBalance: number;
  creditCardBalance: number;
  dueThisMonth: number;
  dueNextMonth: number;
  paidThisMonth: number;
  dueWithin30Days: number;
  activeCount: number;
  overdueCount: number;
  graceEndingSoonCount: number;
  byType: Record<CreditType, { count: number; balance: number }>;
}

export interface ToastMessage {
  id: string;
  title: string;
  body: string;
  tone: 'success' | 'warning' | 'info';
}

export interface LocalBackupPayload {
  version: 2;
  exportedAt: string;
  credits: CreditItem[];
  transactions: TransactionRecord[];
  settings: NotificationSettings;
}
