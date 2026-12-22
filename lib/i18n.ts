import en from "@/lib/messages/en.json"
import am from "@/lib/messages/am.json"

/**
 * Flat key -> text catalogues in lib/messages/<language>.json. Keys follow the
 * "Dashboards" tab of the OAN translation sheet, which Reports Central also uses:
 * a UI text's key is "ui." plus its English in snake case ("{n} apps" -> "ui.n_apps").
 * A text with no translation is shown in English.
 *
 * A language is offered once its catalogue is listed in CATALOGUES. Add it when
 * its translation is complete: lib/messages/<id>.json plus one import here.
 */
const ALL_LANGUAGES = [
  { id: "en", label: "English" },
  { id: "am", label: "አማርኛ (Amharic)" },
  { id: "om", label: "Afaan Oromoo" },
  { id: "ti", label: "ትግርኛ (Tigrinya)" },
  { id: "so", label: "Soomaali" },
] as const

export type Language = (typeof ALL_LANGUAGES)[number]["id"]
export type Params = Record<string, string | number>

const CATALOGUES: Partial<Record<Language, Record<string, string>>> = { en, am }

export const LANGUAGES = ALL_LANGUAGES.filter(item => CATALOGUES[item.id])

export const isLanguage = (value: unknown): value is Language => LANGUAGES.some(item => item.id === value)

const keyFor = (text: string) => "ui." + text.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "")

const fill = (text: string, params?: Params) =>
  params ? text.replace(/\{(\w+)\}/g, (match, name) => (params[name] != null ? String(params[name]) : match)) : text

/** Translates an English UI text, e.g. translate("am", "{n} apps", { n: 3 }). */
export function translate(language: Language, text: string, params?: Params) {
  return fill(language === "en" ? text : CATALOGUES[language]?.[keyFor(text)] ?? text, params)
}

/** Text by its sheet key, for the few texts whose English is ambiguous (e.g. "status.open"). */
export function translateKey(language: Language, key: string, params?: Params) {
  return fill(CATALOGUES[language]?.[key] ?? CATALOGUES.en?.[key] ?? key, params)
}
