import {
  ApplicationConfig,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import {
  provideRouter,
  withInMemoryScrolling,
  withNavigationErrorHandler,
} from '@angular/router';

import { routes } from './app.routes';

const CHUNK_RELOAD_KEY = 'cleardue.navChunkReloadAt';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(
      routes,
      withInMemoryScrolling({ scrollPositionRestoration: 'top' }),
      withNavigationErrorHandler((navError) => {
        if (typeof window === 'undefined') return;
        const msg = String(
          navError.error instanceof Error ? navError.error.message : navError.error ?? '',
        ).toLowerCase();
        const isChunkFailure =
          msg.includes('chunkloaderror') ||
          msg.includes('failed to fetch dynamically imported module') ||
          msg.includes('importing a module script failed') ||
          msg.includes('mime type') ||
          msg.includes('loading chunk');
        if (!isChunkFailure) return;

        const last = Number(window.sessionStorage.getItem(CHUNK_RELOAD_KEY) || '0');
        const now = Date.now();
        if (now - last < 15_000) return;
        window.sessionStorage.setItem(CHUNK_RELOAD_KEY, String(now));
        window.location.assign(navError.url || '/');
      }),
    ),
  ],
};
