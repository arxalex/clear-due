import test from 'node:test';
import assert from 'node:assert/strict';
import {
  convertCurrency,
  ExchangeRatesMap,
  getDirectRate,
  parseExchangeRatesResponse,
  resolveCreditCurrency,
} from './currency-rates';

const SAMPLE_RATES: ExchangeRatesMap = {
  USD: 1,
  UAH: 40,
  EUR: 0.8,
};

test('convertCurrency converts accurately across USD, EUR, and UAH', () => {
  assert.equal(convertCurrency(100, 'USD', 'USD', SAMPLE_RATES), 100);
  assert.equal(convertCurrency(100, 'USD', 'UAH', SAMPLE_RATES), 4000);
  assert.equal(convertCurrency(100, 'USD', 'EUR', SAMPLE_RATES), 80);
  assert.equal(convertCurrency(4000, 'UAH', 'USD', SAMPLE_RATES), 100);
  // 80 EUR -> 100 USD -> 4000 UAH
  assert.equal(convertCurrency(80, 'EUR', 'UAH', SAMPLE_RATES), 4000);
  // 400 UAH -> 10 USD -> 8 EUR
  assert.equal(convertCurrency(400, 'UAH', 'EUR', SAMPLE_RATES), 8);
});

test('getDirectRate returns clean 2-decimal display rate between currencies', () => {
  assert.equal(getDirectRate('USD', 'UAH', SAMPLE_RATES), 40);
  assert.equal(getDirectRate('EUR', 'UAH', SAMPLE_RATES), 50);
  assert.equal(getDirectRate('EUR', 'USD', SAMPLE_RATES), 1.25);
  assert.equal(getDirectRate('USD', 'USD', SAMPLE_RATES), 1);
});

test('parseExchangeRatesResponse parses open.er-api and jsdelivr currency-api payloads', () => {
  const erApi = parseExchangeRatesResponse({
    result: 'success',
    time_last_update_utc: 'Wed, 30 Dec 2026 00:02:32 +0000',
    rates: { USD: 1, UAH: 45.0912, EUR: 0.9388 },
  });
  assert.ok(erApi);
  assert.equal(erApi.rates.USD, 1);
  assert.equal(erApi.rates.UAH, 45.0912);
  assert.equal(erApi.rates.EUR, 0.9388);
  assert.equal(erApi.updatedAt, 'Wed, 30 Dec 2026 00:02:32 +0000');

  const jsDelivr = parseExchangeRatesResponse({
    date: '2026-12-29',
    usd: { usd: 1, uah: 45.1, eur: 0.94 },
  });
  assert.ok(jsDelivr);
  assert.equal(jsDelivr.rates.UAH, 45.1);
  assert.equal(jsDelivr.rates.EUR, 0.94);
  assert.equal(jsDelivr.updatedAt, '2026-12-29');

  // Malformed payload returns null
  assert.equal(parseExchangeRatesResponse(null), null);
  assert.equal(parseExchangeRatesResponse({ rates: { USD: 1, UAH: 0, EUR: 0.9 } }), null);
});

test('resolveCreditCurrency falls back cleanly for legacy records without currency', () => {
  assert.equal(resolveCreditCurrency('EUR', 'USD'), 'EUR');
  assert.equal(resolveCreditCurrency(undefined, 'UAH'), 'UAH');
});
