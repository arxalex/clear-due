import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { AppAlert, CurrencyCode, NotificationSettings, SUPPORTED_CURRENCIES } from '../models/credit';
import { CreditStore } from '../services/credit-store';
import { ExchangeRates } from '../services/exchange-rates';
import { AppLang, I18n } from '../services/i18n';
import { NotificationManager } from '../services/notification-manager';
import { PwaManager } from '../services/pwa-manager';

@Component({
  selector: 'app-settings-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule],
  templateUrl: './settings-page.html',
  styleUrl: './settings-page.scss',
})
export class SettingsPage {
  protected readonly store = inject(CreditStore);
  protected readonly i18n = inject(I18n);
  protected readonly fx = inject(ExchangeRates);
  protected readonly notifications = inject(NotificationManager);
  protected readonly pwa = inject(PwaManager);

  readonly confirmingClear = signal(false);

  readonly langs: { code: AppLang; label: string }[] = [
    { code: 'en', label: 'EN' },
    { code: 'uk', label: 'UA' },
  ];

  readonly currencies = SUPPORTED_CURRENCIES;
  readonly leadOptions = [1, 3, 5, 7];

  readonly rateSummaryLine = computed(() => {
    const target = this.i18n.currency();
    // Subscribe to fx.rates() reactively
    this.fx.rates();
    const others = SUPPORTED_CURRENCIES.filter((c) => c !== target);
    return others
      .map((src) => `1 ${src} = ${this.fx.directRate(src, target)} ${target}`)
      .join(' · ');
  });

  setLang(code: AppLang): void {
    this.i18n.setLang(code);
  }

  setCurrency(code: CurrencyCode): void {
    this.i18n.setCurrency(code);
  }

  refreshRates(): void {
    void this.fx.refresh(true);
  }

  markRead(alert: AppAlert): void {
    this.store.markAlertRead(alert.id);
  }

  triggerTestAlert(): void {
    void this.notifications.sendTestAlert();
  }

  toggleBrowserEnabled(): void {
    this.store.updateSettings({ browserEnabled: !this.store.settings().browserEnabled });
  }

  setLeadDays(days: number): void {
    this.store.updateSettings({ leadDays: days });
  }

  toggleSetting(
    key: 'notifyGracePeriods' | 'notifyPayIn4' | 'notifyInstallments' | 'notifyMortgage',
  ): void {
    const current = this.store.settings()[key];
    const patch: Partial<NotificationSettings> = { [key]: !current };
    this.store.updateSettings(patch);
  }

  exportData(): void {
    const json = this.store.exportBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cleardue-backup-${this.store.todayIso()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    this.notifications.pushToast(this.i18n.t('toastExported'), a.download, 'success');
  }

  importData(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      const result = this.store.importBackupJson(content);
      this.notifications.pushToast(
        result.ok ? this.i18n.t('toastSaved') : 'Error',
        result.message,
        result.ok ? 'success' : 'warning',
      );
      input.value = '';
    };
    reader.readAsText(file);
  }

  confirmClearAll(): void {
    this.store.clearAllData();
    this.confirmingClear.set(false);
    this.notifications.pushToast(this.i18n.t('toastCleared'), '', 'info');
  }
}
