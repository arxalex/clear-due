import { isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, inject, signal } from '@angular/core';
import { ToastMessage } from '../models/credit';
import { CreditStore } from './credit-store';

export type BrowserPermissionState = 'default' | 'granted' | 'denied' | 'unsupported';

const DISPATCHED_KEY = 'cleardue_dispatched_alerts_v1';

@Injectable({ providedIn: 'root' })
export class NotificationManager {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly isBrowser = isPlatformBrowser(this.platformId);
  private readonly store = inject(CreditStore);

  readonly permission = signal<BrowserPermissionState>('default');
  readonly toasts = signal<ToastMessage[]>([]);

  constructor() {
    if (this.isBrowser) {
      this.syncPermission();
      setTimeout(() => this.checkAndDispatchDueAlerts(), 1200);
    }
  }

  syncPermission(): void {
    if (!this.isBrowser || typeof Notification === 'undefined') {
      this.permission.set('unsupported');
      return;
    }
    this.permission.set(Notification.permission as BrowserPermissionState);
  }

  pushToast(title: string, body: string, tone: ToastMessage['tone'] = 'info'): void {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    this.toasts.update((list) => [{ id, title, body, tone }, ...list].slice(0, 3));
    if (this.isBrowser) {
      setTimeout(() => this.dismissToast(id), 4500);
    }
  }

  dismissToast(id: string): void {
    this.toasts.update((list) => list.filter((t) => t.id !== id));
  }

  async requestBrowserPermission(): Promise<BrowserPermissionState> {
    if (!this.isBrowser || typeof Notification === 'undefined') {
      this.permission.set('unsupported');
      this.pushToast(
        'In-app alerts active',
        'Browser push notifications are not supported here, so alerts stay inside ClearDue.',
        'info',
      );
      return 'unsupported';
    }

    try {
      const result = (await Notification.requestPermission()) as BrowserPermissionState;
      this.permission.set(result);
      if (result === 'granted') {
        this.store.updateSettings({ browserEnabled: true });
        this.pushToast(
          'Browser alerts enabled',
          'You will get payment due and penalty-free cutoff notifications.',
          'success',
        );
        await this.dispatchBrowserNotification(
          'ClearDue Alerts Enabled',
          'We will remind you before due dates and credit card grace periods expire.',
          'cleardue-enabled',
        );
      } else if (result === 'denied') {
        this.store.updateSettings({ browserEnabled: false });
        this.pushToast(
          'Browser alerts blocked',
          'Enable notifications in browser site settings, or rely on in-app reminders.',
          'warning',
        );
      }
      return result;
    } catch {
      this.syncPermission();
      return this.permission();
    }
  }

  async dispatchBrowserNotification(title: string, body: string, tag?: string): Promise<boolean> {
    if (!this.isBrowser || typeof Notification === 'undefined') return false;
    if (Notification.permission !== 'granted') return false;

    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg && 'showNotification' in reg) {
          await reg.showNotification(title, {
            body,
            icon: '/pwa-192x192.png',
            badge: '/pwa-192x192.png',
            tag: tag ?? 'cleardue-reminder',
          });
          return true;
        }
      }
      new Notification(title, {
        body,
        icon: '/pwa-192x192.png',
        tag: tag ?? 'cleardue-reminder',
      });
      return true;
    } catch {
      return false;
    }
  }

  async sendTestAlert(): Promise<void> {
    const alert = this.store.addTestAlert();
    const sentNative = await this.dispatchBrowserNotification(
      alert.title,
      alert.message,
      'cleardue-test',
    );
    this.pushToast(
      sentNative ? 'Test alert sent (Browser + App)' : 'Test in-app alert triggered',
      alert.message,
      'success',
    );
  }

  checkAndDispatchDueAlerts(): void {
    if (!this.isBrowser) return;
    if (!this.store.settings().browserEnabled || this.permission() !== 'granted') return;

    const dispatched = this.getDispatchedIds();
    const pending = this.store
      .alerts()
      .filter((a) => !a.read && a.kind !== 'test' && !dispatched.has(a.id));

    for (const item of pending.slice(0, 3)) {
      void this.dispatchBrowserNotification(item.title, item.message, item.id);
      dispatched.add(item.id);
    }

    if (pending.length > 0) {
      this.saveDispatchedIds(dispatched);
    }
  }

  private getDispatchedIds(): Set<string> {
    try {
      const raw = window.localStorage.getItem(DISPATCHED_KEY);
      return new Set(raw ? (JSON.parse(raw) as string[]) : []);
    } catch {
      return new Set();
    }
  }

  private saveDispatchedIds(set: Set<string>): void {
    try {
      window.localStorage.setItem(DISPATCHED_KEY, JSON.stringify(Array.from(set).slice(-60)));
    } catch {
      // Ignore storage write errors
    }
  }
}
