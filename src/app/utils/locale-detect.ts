export interface BrowserLocaleDefaults {
  lang: 'en' | 'uk';
  currency: 'USD' | 'UAH' | 'EUR';
}

const EURO_REGIONS = new Set([
  'AT',
  'BE',
  'BG',
  'CY',
  'DE',
  'EE',
  'ES',
  'FI',
  'FR',
  'GR',
  'HR',
  'IE',
  'IT',
  'LT',
  'LU',
  'LV',
  'MT',
  'NL',
  'PT',
  'SI',
  'SK',
  'AD',
  'MC',
  'SM',
  'VA',
  'ME',
  'XK',
]);

const EURO_TIMEZONES = new Set([
  'Europe/Amsterdam',
  'Europe/Athens',
  'Europe/Berlin',
  'Europe/Bratislava',
  'Europe/Brussels',
  'Europe/Dublin',
  'Europe/Helsinki',
  'Europe/Lisbon',
  'Europe/Ljubljana',
  'Europe/Luxembourg',
  'Europe/Madrid',
  'Europe/Malta',
  'Europe/Monaco',
  'Europe/Paris',
  'Europe/Riga',
  'Europe/Rome',
  'Europe/San_Marino',
  'Europe/Sofia',
  'Europe/Tallinn',
  'Europe/Vatican',
  'Europe/Vienna',
  'Europe/Vilnius',
  'Europe/Zagreb',
  'Asia/Nicosia',
  'Europe/Nicosia',
]);

const UKRAINE_TIMEZONES = new Set([
  'Europe/Kyiv',
  'Europe/Kiev',
  'Europe/Uzhgorod',
  'Europe/Zaporozhye',
]);

function extractRegion(localeTag: string): string {
  const parts = localeTag.replace(/_/g, '-').split('-');
  for (let i = 1; i < parts.length; i++) {
    const seg = parts[i];
    if (/^[a-zA-Z]{2}$/.test(seg)) {
      return seg.toUpperCase();
    }
  }
  return '';
}

export function detectBrowserLocaleDefaults(
  languages: readonly string[] | undefined,
  timeZone?: string,
): BrowserLocaleDefaults {
  const normalized = (languages ?? [])
    .map((l) => (l || '').trim())
    .filter((l) => l.length > 0);

  const primary = normalized[0] ?? '';
  const primaryLower = primary.toLowerCase();

  // Language: Ukrainian if primary language is uk, or uk appears before en
  let lang: 'en' | 'uk' = 'en';
  for (const tag of normalized) {
    const base = tag.toLowerCase().split(/[-_]/)[0];
    if (base === 'uk') {
      lang = 'uk';
      break;
    }
    if (base === 'en') {
      lang = 'en';
      break;
    }
  }

  // Currency: check primary locale region, then remaining locale regions, then timezone
  const primaryRegion = extractRegion(primary);
  if (primaryRegion === 'UA') {
    return { lang, currency: 'UAH' };
  }
  if (primaryRegion && EURO_REGIONS.has(primaryRegion)) {
    return { lang, currency: 'EUR' };
  }
  if (primaryRegion === 'US') {
    return { lang, currency: 'USD' };
  }

  // Bare Ukrainian language (e.g. "uk") defaults to UAH
  if (primaryLower === 'uk' || primaryLower.startsWith('uk-')) {
    return { lang, currency: 'UAH' };
  }

  for (const tag of normalized.slice(1)) {
    const region = extractRegion(tag);
    if (region === 'UA') return { lang, currency: 'UAH' };
    if (region && EURO_REGIONS.has(region)) return { lang, currency: 'EUR' };
    if (region === 'US') return { lang, currency: 'USD' };
  }

  const tz = (timeZone ?? '').trim();
  if (tz && UKRAINE_TIMEZONES.has(tz)) {
    return { lang, currency: 'UAH' };
  }
  if (tz && EURO_TIMEZONES.has(tz)) {
    return { lang, currency: 'EUR' };
  }

  return { lang, currency: 'USD' };
}
