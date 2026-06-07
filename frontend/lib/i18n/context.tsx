'use client';

import React, { createContext, useCallback, useEffect, useState } from 'react';
import type { Locale } from './config';
import { defaultLocale, locales, translations } from './config';

interface I18nContextType {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: string) => string;
  mounted: boolean;
}

// Create a default context value to prevent undefined errors during hydration
const defaultContextValue: I18nContextType = {
  locale: defaultLocale,
  setLocale: () => {},
  t: (key: string) => key,
  mounted: false,
};

const I18nContext = createContext<I18nContextType>(defaultContextValue);

const LOCALE_KEY = 'veritas-locale';

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(defaultLocale);
  const [mounted, setMounted] = useState(false);

  // Load saved locale on mount
  useEffect(() => {
    const saved = localStorage.getItem(LOCALE_KEY) as Locale | null;
    if (saved && locales.includes(saved)) {
      setLocaleState(saved);
    }
    setMounted(true);
  }, []);

  const setLocale = useCallback((newLocale: Locale) => {
    if (locales.includes(newLocale)) {
      setLocaleState(newLocale);
      localStorage.setItem(LOCALE_KEY, newLocale);
    }
  }, []);

  const t = useCallback(
    (key: string): string => {
      return translations[locale][key] || translations[defaultLocale][key] || key;
    },
    [locale]
  );

  return (
    <I18nContext.Provider value={{ locale, setLocale, t, mounted }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useI18nContext() {
  const context = React.useContext(I18nContext);
  return context;
}
