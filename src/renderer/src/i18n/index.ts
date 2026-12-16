import type { Language } from '../../../shared/settings';
import en from './en.json';

const dictionaries: Record<Language, unknown> = { en };

let currentLanguage: Language = 'en';

export function setLanguage(language: string): void {
  if (Object.prototype.hasOwnProperty.call(dictionaries, language)) {
    currentLanguage = language as Language;
  }
}

export function getLanguage(): Language {
  return currentLanguage;
}

function lookup(dictionary: unknown, key: string): string | undefined {
  let cursor: unknown = dictionary;
  for (const part of key.split('.')) {
    if (typeof cursor !== 'object' || cursor === null) {
      return undefined;
    }
    cursor = (cursor as Record<string, unknown>)[part];
  }
  return typeof cursor === 'string' ? cursor : undefined;
}

export function t(key: string, params?: Record<string, string | number>): string {
  const value =
    lookup(dictionaries[currentLanguage], key) ?? lookup(dictionaries.en, key) ?? key;
  if (params === undefined) {
    return value;
  }
  return value.replace(/\{(\w+)\}/g, (match, name: string) => {
    const replacement = params[name];
    return replacement === undefined ? match : String(replacement);
  });
}
