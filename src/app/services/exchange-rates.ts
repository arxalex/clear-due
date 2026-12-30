import { isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, inject, signal } from '@angular/core';
import { CurrencyCode } from '../models/credit';
import {
  convertCurrency,
  DEFAULT_FALLBACK_RATES,
  ExchangeRatesMap,
  getDirectRate,
  parseExchangeRatesResponse,
} from '../utils/currency-rates';

const CACHE_KEY = 'cleardue_fx_rates_v1';
const CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours

const PRIMARY_API_URL = 'https://open.er-api.com/v6/latest/USD';
const FALLBACK_API_URL =
  'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json';

interface CachedRates {
  rates: ExchangeRatesMap;
  fetchedAt: number;
  updatedAt?: string;
}

@Injectable({ providedIn: 'root' })
export class ExchangeRates {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly isBrowser = isPlatformBrowser(this.platformId);

  readonly rates = signal<ExchangeRatesMap>({ ...DEFAULT_FALLBACK_RATES });
  readonly updatedAt = signal<string | null>(null);
  readonly fetchedAt = signal<number | null>(null);
  readonly loading = signal<boolean>(false);

  constructor() {
    if (this.isBrowser) {
      const hasFreshCache = this.hydrateFromCache();
      if (!hasFreshCache) {
        void this.refresh();
      }
    }
  }

  convert(amount: number, from: CurrencyCode | undefined, to: CurrencyCode): number {
    const sourceCurrency = from ?? to;
    return convertCurrency(amount, sourceCurrency, to, this.rates());
  }

  directRate(from: CurrencyCode, to: CurrencyCode): number {
    return getDirectRate(from, to, this.rates());
  }

  async refresh(force = false): Promise<boolean> {
    if (!this.isBrowser) return false;
    if (this.loading()) return false;

    const lastFetch = this.fetchedAt();
    if (!force && lastFetch && Date.now() - lastFetch < CACHE_TTL_MS) {
      return true;
    }

    this.loading.set(true);
    try {
      const fetched =
        (await this.fetchFromEndpoint(PRIMARY_API_URL)) ??
        (await this.fetchFromEndpoint(FALLBACK_API_URL));

      if (!fetched) {
        return false;
      }

      const now = Date.now();
      this.rates.set(fetched.rates);
      this.fetchedAt.set(now);
      this.updatedAt.set(fetched.updatedAt ?? new Date(now).toISOString().slice(0, 10));
      this.saveToCache({
        rates: fetched.rates,
        fetchedAt: now,
        updatedAt: fetched.updatedAt,
      });
      return true;
    } finally {
      this.loading.set(false);
    }
  }

  private async fetchFromEndpoint(
    url: string,
  ): Promise<{ rates: ExchangeRatesMap; updatedAt?: string } | null> {
    try {
      const res = await fetch(url, { method: 'GET' });
      if (!res.ok) return null;
      const json: unknown = await res.json();
      return parseExchangeRatesResponse(json);
    } catch {
      return null;
    }
  }

  private hydrateFromCache(): boolean {
    try {
      const raw = window.localStorage.getItem(CACHE_KEY);
      if (!raw) return false;
      const parsed = JSON.parse(raw) as Partial<CachedRates>;
      if (
        !parsed.rates ||
        !Number.isFinite(parsed.rates.USD) ||
        !Number.isFinite(parsed.rates.UAH) ||
        !Number.isFinite(parsed.rates.EUR) ||
        parsed.rates.UAH <= 0 ||
        parsed.rates.EUR <= 0
      ) {
        return false;
      }
      this.rates.set({
        USD: 1,
        UAH: parsed.rates.UAH,
        EUR: parsed.rates.EUR,
      });
      const fetchedAt = typeof parsed.fetchedAt === 'number' ? parsed.fetchedAt : 0;
      if (fetchedAt > 0) {
        this.fetchedAt.set(fetchedAt);
      }
      if (parsed.updatedAt) {
        this.updatedAt.set(parsed.updatedAt);
      }
      return fetchedAt > 0 && Date.now() - fetchedAt < CACHE_TTL_MS;
    } catch {
      return false;
    }
  }

  private saveToCache(payload: CachedRates): void {
    try {
      window.localStorage.setItem(CACHE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }
}
