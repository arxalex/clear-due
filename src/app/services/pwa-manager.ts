import { isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, computed, inject, signal } from '@angular/core';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

@Injectable({ providedIn: 'root' })
export class PwaManager {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly isBrowser = isPlatformBrowser(this.platformId);

  private deferredPrompt: BeforeInstallPromptEvent | null = null;

  readonly isInstallable = signal<boolean>(false);
  readonly isInstalled = signal<boolean>(false);
  readonly isIOS = signal<boolean>(false);
  readonly isOnline = signal<boolean>(true);
  readonly swRegistered = signal<boolean>(false);
  readonly showInstallGuide = signal<boolean>(false);

  readonly canPromptInstall = computed(() => !this.isInstalled() && (this.isInstallable() || this.isIOS()));

  constructor() {
    if (this.isBrowser) {
      this.initBrowserListeners();
      this.registerServiceWorker();
    }
  }

  private initBrowserListeners(): void {
    const standaloneQuery = window.matchMedia('(display-mode: standalone)');
    const computeStandalone = () =>
      standaloneQuery.matches ||
      window.matchMedia('(display-mode: minimal-ui)').matches ||
      window.matchMedia('(display-mode: fullscreen)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true;

    this.isInstalled.set(computeStandalone());
    standaloneQuery.addEventListener?.('change', () => {
      if (computeStandalone()) {
        this.isInstalled.set(true);
      }
    });

    const ua = window.navigator.userAgent.toLowerCase();
    this.isIOS.set(/iphone|ipad|ipod/.test(ua));
    this.isOnline.set(window.navigator.onLine);

    document.addEventListener(
      'gesturestart',
      (event: Event) => {
        event.preventDefault();
      },
      { passive: false },
    );

    window.addEventListener('beforeinstallprompt', (event: Event) => {
      event.preventDefault();
      this.deferredPrompt = event as BeforeInstallPromptEvent;
      this.isInstallable.set(true);
    });

    window.addEventListener('appinstalled', () => {
      this.isInstalled.set(true);
      this.isInstallable.set(false);
      this.deferredPrompt = null;
    });

    window.addEventListener('online', () => this.isOnline.set(true));
    window.addEventListener('offline', () => this.isOnline.set(false));

    const recoverFromStaleChunk = (message: string) => {
      const lower = message.toLowerCase();
      const isChunkError =
        lower.includes('chunkloaderror') ||
        lower.includes('failed to fetch dynamically imported module') ||
        lower.includes('importing a module script failed') ||
        lower.includes('not a valid javascript mime type');
      if (!isChunkError) return;

      const reloadKey = 'cleardue.chunkReloadAt';
      const last = Number(sessionStorage.getItem(reloadKey) || '0');
      const now = Date.now();
      if (now - last < 15_000) return;
      sessionStorage.setItem(reloadKey, String(now));
      window.location.reload();
    };

    window.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => {
      const reason = event.reason;
      const msg =
        typeof reason === 'string'
          ? reason
          : reason instanceof Error
            ? reason.message
            : String(reason ?? '');
      recoverFromStaleChunk(msg);
    });

    window.addEventListener('error', (event: ErrorEvent) => {
      recoverFromStaleChunk(event.message || '');
    });
  }

  private registerServiceWorker(): void {
    if (!('serviceWorker' in navigator)) return;
    const swUrl = new URL('sw.js', document.baseURI).pathname;
    navigator.serviceWorker
      .register(swUrl, { updateViaCache: 'none' })
      .then((registration) => {
        this.swRegistered.set(true);
        void registration.update();
      })
      .catch(() => {
        this.swRegistered.set(false);
      });
  }

  async promptInstall(): Promise<'accepted' | 'dismissed' | 'guide'> {
    if (this.deferredPrompt) {
      await this.deferredPrompt.prompt();
      const { outcome } = await this.deferredPrompt.userChoice;
      if (outcome === 'accepted') {
        this.isInstalled.set(true);
        this.isInstallable.set(false);
        this.deferredPrompt = null;
      }
      return outcome;
    }
    this.showInstallGuide.set(true);
    return 'guide';
  }

  openInstallGuide(): void {
    this.showInstallGuide.set(true);
  }

  closeInstallGuide(): void {
    this.showInstallGuide.set(false);
  }
}
