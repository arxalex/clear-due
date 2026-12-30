import assert from 'node:assert/strict';
import test from 'node:test';
import { detectBrowserLocaleDefaults } from './locale-detect';

test('detects Ukrainian language and UAH currency for uk-UA browser', () => {
  assert.deepEqual(detectBrowserLocaleDefaults(['uk-UA', 'en-US'], 'Europe/Kyiv'), {
    lang: 'uk',
    currency: 'UAH',
  });
});

test('detects uk language and UAH currency for bare uk locale', () => {
  assert.deepEqual(detectBrowserLocaleDefaults(['uk']), {
    lang: 'uk',
    currency: 'UAH',
  });
});

test('detects EN language and UAH currency when user prefers en-UA or Europe/Kyiv with bare en', () => {
  assert.deepEqual(detectBrowserLocaleDefaults(['en-UA']), {
    lang: 'en',
    currency: 'UAH',
  });
  assert.deepEqual(detectBrowserLocaleDefaults(['en'], 'Europe/Kyiv'), {
    lang: 'en',
    currency: 'UAH',
  });
});

test('detects EN language and EUR currency for Eurozone locales and timezones', () => {
  assert.deepEqual(detectBrowserLocaleDefaults(['de-DE', 'en-US'], 'Europe/Berlin'), {
    lang: 'en',
    currency: 'EUR',
  });
  assert.deepEqual(detectBrowserLocaleDefaults(['en'], 'Europe/Paris'), {
    lang: 'en',
    currency: 'EUR',
  });
});

test('detects EN language and USD currency for US or unknown fallback locales', () => {
  assert.deepEqual(detectBrowserLocaleDefaults(['en-US'], 'America/New_York'), {
    lang: 'en',
    currency: 'USD',
  });
  assert.deepEqual(detectBrowserLocaleDefaults([]), {
    lang: 'en',
    currency: 'USD',
  });
});
