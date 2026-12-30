import { CurrencyCode, SUPPORTED_CURRENCIES } from '../models/credit';

/**
 * Exchange rates expressed as units of currency per 1 USD.
 * Example: { USD: 1, UAH: 45.09, EUR: 0.94 }
 */
export type ExchangeRatesMap = Record<CurrencyCode, number>;

export const DEFAULT_FALLBACK_RATES: ExchangeRatesMap = {
  USD: 1,
  UAH: 45.09,
  EUR: 0.94,
};

export interface ParsedRatesResult {
  rates: ExchangeRatesMap;
  updatedAt?: string;
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

export function isSupportedCurrency(value: unknown): value is CurrencyCode {
  return typeof value === 'string' && (SUPPORTED_CURRENCIES as readonly string[]).includes(value);
}

export function resolveCreditCurrency(
  currency: CurrencyCode | undefined,
  fallback: CurrencyCode,
): CurrencyCode {
  return currency && isSupportedCurrency(currency) ? currency : fallback;
}

export function convertCurrency(
  amount: number,
  from: CurrencyCode,
  to: CurrencyCode,
  rates: ExchangeRatesMap,
): number {
  if (!Number.isFinite(amount)) return 0;
  if (from === to) return roundMoney(amount);

  const fromRate = rates[from];
  const toRate = rates[to];
  if (!Number.isFinite(fromRate) || fromRate <= 0 || !Number.isFinite(toRate) || toRate <= 0) {
    return roundMoney(amount);
  }

  return roundMoney((amount / fromRate) * toRate);
}

/**
 * Formats 1 unit of `from` expressed in `to` (e.g. 1 USD = 45.09 UAH).
 */
export function getDirectRate(
  from: CurrencyCode,
  to: CurrencyCode,
  rates: ExchangeRatesMap,
): number {
  if (from === to) return 1;
  const fromRate = rates[from];
  const toRate = rates[to];
  if (!Number.isFinite(fromRate) || fromRate <= 0 || !Number.isFinite(toRate) || toRate <= 0) {
    return 1;
  }
  return Math.round((toRate / fromRate) * 100) / 100;
}

/**
 * Parses responses from either:
 * 1) ExchangeRate-API Open Access (`https://open.er-api.com/v6/latest/USD`)
 *    { result: "success", rates: { USD: 1, UAH: ..., EUR: ... }, time_last_update_utc: "..." }
 * 2) Fawazahmed0 Currency API (`https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json`)
 *    { date: "YYYY-MM-DD", usd: { usd: 1, uah: ..., eur: ... } }
 */
export function parseExchangeRatesResponse(payload: unknown): ParsedRatesResult | null {
  if (!payload || typeof payload !== 'object') return null;
  const obj = payload as Record<string, unknown>;

  let rawTable: Record<string, unknown> | null = null;
  let updatedAt: string | undefined;

  if (obj['rates'] && typeof obj['rates'] === 'object') {
    rawTable = obj['rates'] as Record<string, unknown>;
    if (typeof obj['time_last_update_utc'] === 'string') {
      updatedAt = obj['time_last_update_utc'];
    }
  } else if (obj['usd'] && typeof obj['usd'] === 'object') {
    rawTable = obj['usd'] as Record<string, unknown>;
    if (typeof obj['date'] === 'string') {
      updatedAt = obj['date'];
    }
  }

  if (!rawTable) return null;

  const usd = Number(rawTable['USD'] ?? rawTable['usd'] ?? 1);
  const uah = Number(rawTable['UAH'] ?? rawTable['uah']);
  const eur = Number(rawTable['EUR'] ?? rawTable['eur']);

  if (
    !Number.isFinite(usd) ||
    usd <= 0 ||
    !Number.isFinite(uah) ||
    uah <= 0 ||
    !Number.isFinite(eur) ||
    eur <= 0
  ) {
    return null;
  }

  return {
    rates: {
      USD: 1,
      UAH: uah / usd,
      EUR: eur / usd,
    },
    updatedAt,
  };
}
