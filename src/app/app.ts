import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { PwaInstallModal } from './components/pwa-install-modal';
import { CreditStore } from './services/credit-store';
import { I18n } from './services/i18n';
import { NotificationManager } from './services/notification-manager';
import { PwaManager } from './services/pwa-manager';

@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule, RouterLink, RouterOutlet, PwaInstallModal],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  protected readonly store = inject(CreditStore);
  protected readonly i18n = inject(I18n);
  protected readonly notifications = inject(NotificationManager);
  protected readonly pwa = inject(PwaManager);
  private readonly router = inject(Router);

  readonly currentUrl = signal<string>(this.router.url || '/');

  readonly isHome = computed(() => {
    const clean = this.currentUrl().split('?')[0];
    return clean === '/' || clean === '';
  });

  readonly isSettings = computed(() => this.currentUrl().startsWith('/settings'));

  constructor() {
    this.router.events
      .pipe(filter((ev): ev is NavigationEnd => ev instanceof NavigationEnd))
      .subscribe((ev) => {
        this.currentUrl.set(ev.urlAfterRedirects);
      });
  }

  goBack(): void {
    const clean = this.currentUrl().split('?')[0];
    if (clean.startsWith('/add/')) {
      void this.router.navigateByUrl('/add');
      return;
    }
    if (clean.startsWith('/credits/') && clean.endsWith('/edit')) {
      const detailUrl = clean.slice(0, -'/edit'.length);
      void this.router.navigateByUrl(detailUrl);
      return;
    }
    if (clean.startsWith('/credits/')) {
      void this.router.navigateByUrl('/credits');
      return;
    }
    void this.router.navigateByUrl('/');
  }
}
