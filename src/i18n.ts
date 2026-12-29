import { useSyncExternalStore } from 'react';
import { readStored, writeStored } from './prefs';
import en from './locales/en.json' with { type: 'json' };
import zhCN from './locales/zh-CN.json' with { type: 'json' };
import zhTW from './locales/zh-TW.json' with { type: 'json' };
import ja from './locales/ja.json' with { type: 'json' };
import ko from './locales/ko.json' with { type: 'json' };
import es from './locales/es.json' with { type: 'json' };
import ptBR from './locales/pt-BR.json' with { type: 'json' };
import fr from './locales/fr.json' with { type: 'json' };
import de from './locales/de.json' with { type: 'json' };
import it from './locales/it.json' with { type: 'json' };
import ru from './locales/ru.json' with { type: 'json' };
import ar from './locales/ar.json' with { type: 'json' };
import hi from './locales/hi.json' with { type: 'json' };
import id from './locales/id.json' with { type: 'json' };
import th from './locales/th.json' with { type: 'json' };
import tr from './locales/tr.json' with { type: 'json' };
import vi from './locales/vi.json' with { type: 'json' };
import bn from './locales/bn.json' with { type: 'json' };

export const languages = [
  { value: 'en', label: 'English' },
  { value: 'zh-CN', label: '简体中文' },
  { value: 'zh-TW', label: '繁體中文' },
  { value: 'ja', label: '日本語' },
  { value: 'ko', label: '한국어' },
  { value: 'es', label: 'Español' },
  { value: 'pt-BR', label: 'Português (Brasil)' },
  { value: 'fr', label: 'Français' },
  { value: 'de', label: 'Deutsch' },
  { value: 'it', label: 'Italiano' },
  { value: 'ru', label: 'Русский' },
  { value: 'ar', label: 'العربية' },
  { value: 'hi', label: 'हिन्दी' },
  { value: 'id', label: 'Bahasa Indonesia' },
  { value: 'th', label: 'ไทย' },
  { value: 'tr', label: 'Türkçe' },
  { value: 'vi', label: 'Tiếng Việt' },
  { value: 'bn', label: 'বাংলা' },
] as const;
export type Locale = (typeof languages)[number]['value'];
export type LanguageChoice = Locale | 'auto';
const choices = ['auto', ...languages.map(({ value }) => value)] as const;
const KEY = 'deck.language';
const tables: Record<Locale, Record<string, string>> = { en, 'zh-CN': zhCN, 'zh-TW': zhTW, ja, ko, es, 'pt-BR': ptBR, fr, de, it, ru, ar, hi, id, th, tr, vi, bn };
export function detectLocale(preferences: readonly string[]): Locale {
  for (const raw of preferences) {
    const code = raw.toLowerCase().replace(/_/g, '-');
    if (/^zh(?:-|$)/.test(code)) {
      // An explicit script is authoritative even when the region typically uses another script.
      const script = code.split('-')[1];
      if (script === 'hans') return 'zh-CN';
      if (script === 'hant') return 'zh-TW';
      return /(?:^|-)(?:tw|hk|mo)(?:-|$)/.test(code) ? 'zh-TW' : 'zh-CN';
    }
    const language = code.split('-')[0];
    if (language === 'pt') return 'pt-BR';
    if (languages.some(({ value }) => value === language)) return language as Locale;
  }
  return 'en';
}
let choice: LanguageChoice = readStored(KEY, choices, 'auto');
const systemLocale = () => detectLocale(typeof navigator === 'undefined' ? [] : navigator.languages?.length ? navigator.languages : [navigator.language]);
let locale: Locale = choice === 'auto' ? systemLocale() : choice;
const subscribers = new Set<() => void>();
function subscribe(fn: () => void) {
  subscribers.add(fn);
  return () => { subscribers.delete(fn); };
}
function updateDocument() {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = locale;
    document.documentElement.dir = locale === 'ar' ? 'rtl' : 'ltr';
  }
}
export function currentLocale() { return locale; }
export function setLanguage(next: LanguageChoice) {
  if (!choices.includes(next)) return;
  choice = next;
  writeStored(KEY, next);
  locale = choice === 'auto' ? systemLocale() : choice;
  updateDocument();
  subscribers.forEach((fn) => fn());
}
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  updateDocument();
  window.addEventListener('languagechange', () => {
    if (choice !== 'auto') return;
    locale = systemLocale();
    updateDocument();
    subscribers.forEach((fn) => fn());
  });
}
export function useLanguage(): [Locale, LanguageChoice, typeof setLanguage] {
  const snapshot = useSyncExternalStore(subscribe, () => choice + ':' + locale);
  // The snapshot includes the selected mode as well as the resolved locale.
  void snapshot;
  return [locale, choice, setLanguage];
}

/** UI messages use the original Chinese text as stable keys. Interpolation replaces
 * only numbered placeholders and never interprets a filename or endpoint as a key. */
export function t(source: string, ...args: (string | number | boolean | null | undefined)[]): string {
  const message = tables[locale][source] ?? source;
  return message.replace(/\{(\d+)\}/g, (match, index: string) => {
    const value = args[Number(index)];
    return value === undefined ? match : String(value);
  });
}

// Native messages are received in the original Chinese. Match only complete,
// known messages, never substrings of paths or raw troubleshooting details.
const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const templates = Object.keys(zhCN)
  .filter((key) => /\{\d+\}/.test(key))
  .sort((a, b) => b.length - a.length)
  .map((key) => {
    const slots: number[] = [];
    const parts = key.split(/(\{\d+\})/g);
    const pattern = parts.map((part) => {
      const match = /^\{(\d+)\}$/.exec(part);
      if (!match) return escapeRegex(part);
      slots.push(Number(match[1]));
      return '([\\s\\S]+?)';
    }).join('');
    return { key, regex: new RegExp('^' + pattern + '$'), slots };
  });
export function knownBackendText(source: string): string | undefined {
  if (!source) return source;
  if (Object.hasOwn(tables[locale], source)) return t(source);
  for (const { key, regex, slots } of templates) {
    const match = regex.exec(source);
    if (!match) continue;
    const args: string[] = [];
    slots.forEach((slot, i) => { args[slot] = match[i + 1]; });
    return t(key, ...args);
  }
  return undefined;
}

export function backendText(source: string): string {
  return knownBackendText(source) ?? source;
}
