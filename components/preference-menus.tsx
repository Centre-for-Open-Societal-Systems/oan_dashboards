"use client"

import { useSyncExternalStore } from "react"
import { useTheme } from "next-themes"
import { usePreferences } from "@/components/preferences-provider"
import { CALENDARS, isCalendar } from "@/lib/calendar"
import { LANGUAGES, isLanguage } from "@/lib/i18n"
import { THEMES } from "@/lib/themes"

const noop = () => () => {}

function Menu({ label, value, options, onChange }: {
  label: string; value: string; options: readonly { id: string; label: string }[]; onChange: (value: string) => void
}) {
  return <label className="flex items-center gap-2 text-sm text-[var(--muted-ink)]">{label}
    <select className="rounded-lg border bg-white px-2 py-2 text-[var(--ink)]" value={value} onChange={event => onChange(event.target.value)}>
      {options.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
    </select>
  </label>
}

/** Theme, language and calendar menus. Each choice is kept in the browser. */
export function PreferenceMenus() {
  const { theme, setTheme } = useTheme()
  const { language, calendar, setLanguage, setCalendar, tx, t } = usePreferences()
  // The saved theme is only known in the browser, so the server leaves its menu out.
  const inBrowser = useSyncExternalStore(noop, () => true, () => false)
  return <div className="flex flex-wrap items-center gap-3">
    {inBrowser && <Menu label={tx("Theme")} value={theme ?? "ati"} onChange={setTheme}
      options={THEMES.map(item => ({ id: item.id, label: t(item.key) }))} />}
    <Menu label={tx("Language")} value={language} options={LANGUAGES} onChange={value => isLanguage(value) && setLanguage(value)} />
    <Menu label={tx("Calendar")} value={calendar} onChange={value => isCalendar(value) && setCalendar(value)}
      options={CALENDARS.map(item => ({ id: item.id, label: tx(item.label) }))} />
  </div>
}
