import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { ScheduledPayment } from '../models/credit';
import { CreditStore } from '../services/credit-store';
import { I18n } from '../services/i18n';
import { NotificationManager } from '../services/notification-manager';
import { parseIsoDate, toIsoDate } from '../utils/credit-math';

interface CalendarDayCell {
  iso: string;
  dayNum: number;
  inMonth: boolean;
  isToday: boolean;
  events: ScheduledPayment[];
  hasOverdue: boolean;
  hasGrace: boolean;
}

@Component({
  selector: 'app-calendar-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule, RouterLink],
  templateUrl: './calendar-page.html',
  styleUrl: './calendar-page.scss',
})
export class CalendarPage {
  protected readonly store = inject(CreditStore);
  protected readonly i18n = inject(I18n);
  private readonly notifications = inject(NotificationManager);

  private readonly initialToday = parseIsoDate(this.store.todayIso());
  readonly viewYear = signal(this.initialToday.getFullYear());
  readonly viewMonth = signal(this.initialToday.getMonth());
  readonly selectedDate = signal<string | null>(null);

  readonly weekdays = computed(() =>
    this.i18n.lang() === 'uk'
      ? ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд']
      : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
  );

  readonly calendarCells = computed<CalendarDayCell[]>(() => {
    const year = this.viewYear();
    const month = this.viewMonth();
    const today = this.store.todayIso();
    const events = this.store.scheduledPayments();

    const byDate = new Map<string, ScheduledPayment[]>();
    for (const ev of events) {
      const list = byDate.get(ev.dueDate) ?? [];
      list.push(ev);
      byDate.set(ev.dueDate, list);
    }

    const firstOfMonth = new Date(year, month, 1);
    const jsDay = firstOfMonth.getDay(); // 0=Sun..6=Sat
    const mondayOffset = (jsDay + 6) % 7;
    const gridStart = new Date(year, month, 1 - mondayOffset);

    const cells: CalendarDayCell[] = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
      const iso = toIsoDate(d);
      const dayEvents = byDate.get(iso) ?? [];
      cells.push({
        iso,
        dayNum: d.getDate(),
        inMonth: d.getMonth() === month,
        isToday: iso === today,
        events: dayEvents,
        hasOverdue: dayEvents.some((e) => e.status === 'overdue'),
        hasGrace: dayEvents.some((e) => e.kind === 'grace_end' || e.creditType === 'credit_card'),
      });
    }
    return cells;
  });

  readonly visibleEvents = computed(() => {
    const sel = this.selectedDate();
    const all = this.store.scheduledPayments();
    if (sel) {
      return all.filter((e) => e.dueDate === sel);
    }
    const year = this.viewYear();
    const monthStr = String(this.viewMonth() + 1).padStart(2, '0');
    const prefix = `${year}-${monthStr}`;
    const inMonth = all.filter((e) => e.dueDate.startsWith(prefix));
    return inMonth.length > 0 ? inMonth : all.slice(0, 12);
  });

  shiftMonth(delta: number): void {
    const next = new Date(this.viewYear(), this.viewMonth() + delta, 1);
    this.viewYear.set(next.getFullYear());
    this.viewMonth.set(next.getMonth());
    this.selectedDate.set(null);
  }

  goToday(): void {
    const d = parseIsoDate(this.store.todayIso());
    this.viewYear.set(d.getFullYear());
    this.viewMonth.set(d.getMonth());
    this.selectedDate.set(null);
  }

  toggleDate(iso: string): void {
    this.selectedDate.set(this.selectedDate() === iso ? null : iso);
  }

  markPaid(item: ScheduledPayment): void {
    const rec = this.store.recordPayment(item.creditId, item.amount, item.stepIndex, item.cycleId);
    if (rec) {
      this.notifications.pushToast(
        this.i18n.t('toastPaid'),
        `${this.i18n.formatMoney(rec.amount, rec.currency)} · ${rec.creditName}`,
        'success',
      );
    }
  }
}
