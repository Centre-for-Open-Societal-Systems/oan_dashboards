/**
 * Ethiopian and Gregorian dates, converted through the Julian day number.
 * Ethiopian months: 12 of 30 days, then Pagume (5 days, 6 in the year before a Gregorian leap year).
 * Same rules as Reports Central (frontend/src/utils/calendar.js).
 */
import type { Language } from "@/lib/i18n"

export const CALENDARS = [
  { id: "ethiopian", label: "Ethiopian" },
  { id: "gregorian", label: "Gregorian" },
] as const

export type Calendar = (typeof CALENDARS)[number]["id"]

export const isCalendar = (value: unknown): value is Calendar => CALENDARS.some(item => item.id === value)

// Julian day number of 1 Meskerem of year 0 (E.C.); the year arithmetic below counts from it.
const JDN_OFFSET = 1723856

// Month names per language; a language without its own uses the English ones.
const MONTHS: Record<Calendar, Partial<Record<Language, string[]>> & { en: string[] }> = {
  gregorian: {
    en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
    am: ["ጃን", "ፌብ", "ማርች", "ኤፕሪ", "ሜይ", "ጁን", "ጁላይ", "ኦገስ", "ሴፕቴ", "ኦክቶ", "ኖቬም", "ዲሴም"],
  },
  ethiopian: {
    en: ["Meskerem", "Tikimt", "Hidar", "Tahsas", "Tir", "Yekatit", "Megabit", "Miyazya", "Ginbot", "Sene", "Hamle", "Nehase", "Pagume"],
    am: ["መስከረም", "ጥቅምት", "ኅዳር", "ታኅሣሥ", "ጥር", "የካቲት", "መጋቢት", "ሚያዝያ", "ግንቦት", "ሰኔ", "ሐምሌ", "ነሐሴ", "ጳጉሜን"],
  },
}

function gregorianToJdn(y: number, m: number, d: number) {
  const a = Math.floor((14 - m) / 12)
  const yy = y + 4800 - a
  const mm = m + 12 * a - 3
  return d + Math.floor((153 * mm + 2) / 5) + 365 * yy + Math.floor(yy / 4) - Math.floor(yy / 100) + Math.floor(yy / 400) - 32045
}

function jdnToEthiopian(jdn: number) {
  const r = (((jdn - JDN_OFFSET) % 1461) + 1461) % 1461
  const n = (r % 365) + 365 * Math.floor(r / 1460)
  const y = 4 * Math.floor((jdn - JDN_OFFSET) / 1461) + Math.floor(r / 365) - Math.floor(r / 1460)
  return [y, Math.floor(n / 30) + 1, (n % 30) + 1]
}

/**
 * Labels a service date: "2026-04" (a month bucket), "2026-09-14" (a day) or "Apr" (a month name).
 * Services group months by the Gregorian calendar, so a month keeps its Gregorian name
 * (its days would not line up with an Ethiopian month); a day is converted.
 * Anything else is returned as it is.
 */
export function formatDate(value: string, calendar: Calendar, language: Language, { year = true } = {}) {
  const names = (of: Calendar) => MONTHS[of][language] ?? MONTHS[of].en
  // A2C sends a month name alone ("Jul") until it returns year-month keys.
  const named = MONTHS.gregorian.en.indexOf(value)
  if (named >= 0) return names("gregorian")[named]
  const month = value.match(/^(\d{4})-(\d{2})$/)
  if (month) return `${names("gregorian")[Number(month[2]) - 1]} ${month[1]}`
  const day = value.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T)/)
  if (!day) return value
  const [gy, gm, gd] = day.slice(1).map(Number)
  const [y, m, d] = calendar === "ethiopian" ? jdnToEthiopian(gregorianToJdn(gy, gm, gd)) : [gy, gm, gd]
  return `${d} ${names(calendar)[m - 1]}${year ? ` ${y}` : ""}`
}
