"use client"

import { createContext, useCallback, useContext, useMemo, useState } from "react"
import { formatDate, type Calendar } from "@/lib/calendar"
import { translate, translateKey, type Language, type Params } from "@/lib/i18n"
import { CALENDAR_COOKIE, LANGUAGE_COOKIE, type Preferences } from "@/lib/preferences"

interface PreferencesValue extends Preferences {
  setLanguage: (language: Language) => void
  setCalendar: (calendar: Calendar) => void
  /** Translates an English UI text. */
  tx: (text: string, params?: Params) => string
  /** Translates a text by its sheet key. */
  t: (key: string, params?: Params) => string
  /** Labels a service date in the chosen calendar and language. */
  date: (value: string, options?: { year?: boolean }) => string
}

const PreferencesContext = createContext<PreferencesValue | null>(null)

const saveCookie = (name: string, value: string) => {
  const secure = location.protocol === "https:" ? "; secure" : ""
  document.cookie = `${name}=${value}; path=/; max-age=31536000; samesite=lax${secure}`
}

export function PreferencesProvider({ initial, children }: { initial: Preferences; children: React.ReactNode }) {
  const [language, setLanguageState] = useState(initial.language)
  const [calendar, setCalendarState] = useState(initial.calendar)

  const setLanguage = useCallback((value: Language) => {
    saveCookie(LANGUAGE_COOKIE, value)
    document.documentElement.lang = value
    setLanguageState(value)
  }, [])

  const setCalendar = useCallback((value: Calendar) => {
    saveCookie(CALENDAR_COOKIE, value)
    setCalendarState(value)
  }, [])

  // Separate callbacks, so a calendar switch does not redo work that depends only on tx.
  const tx = useCallback((text: string, params?: Params) => translate(language, text, params), [language])
  const t = useCallback((key: string, params?: Params) => translateKey(language, key, params), [language])
  const date = useCallback((raw: string, options?: { year?: boolean }) => formatDate(raw, calendar, language, options), [calendar, language])

  const value = useMemo<PreferencesValue>(
    () => ({ language, calendar, setLanguage, setCalendar, tx, t, date }),
    [language, calendar, setLanguage, setCalendar, tx, t, date],
  )

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>
}

export function usePreferences() {
  const value = useContext(PreferencesContext)
  if (!value) throw new Error("usePreferences must be used inside PreferencesProvider")
  return value
}
