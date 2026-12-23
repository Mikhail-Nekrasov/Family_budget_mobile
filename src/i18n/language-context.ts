import { createContext } from "react";

import type { Messages } from './en';
import type { Language } from './languages';

export type LanguageContextValue = {
  language: Language;
  setLanguage: (language: Language) => void;
  locale: string;
  translations: Messages;
};

export const LanguageContext =
  createContext<LanguageContextValue | null>(null);