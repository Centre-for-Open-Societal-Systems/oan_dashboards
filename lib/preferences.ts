import { isCalendar, type Calendar } from "@/lib/calendar"
import { isLanguage, type Language } from "@/lib/i18n"

/** Language and calendar are kept per browser in cookies, so the server renders the page in them. */
export const LANGUAGE_COOKIE = "oan.language"
export const CALENDAR_COOKIE = "oan.calendar"

export interface Preferences {
  language: Language
  calendar: Calendar
}

export function readPreferences(cookie: (name: string) => string | undefined): Preferences {
  const language = cookie(LANGUAGE_COOKIE)
  const calendar = cookie(CALENDAR_COOKIE)
  return {
    language: isLanguage(language) ? language : "en",
    calendar: isCalendar(calendar) ? calendar : "ethiopian",
  }
}
