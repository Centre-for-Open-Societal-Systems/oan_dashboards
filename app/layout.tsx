import type { Metadata } from 'next'
import { GeistSans } from 'geist/font/sans'
import { GeistMono } from 'geist/font/mono'
import './globals.css'
import { cookies } from 'next/headers'
import { PreferencesProvider } from '@/components/preferences-provider'
import { ThemeProvider } from '@/components/theme-provider'
import { readPreferences } from '@/lib/preferences'
import { THEMES } from '@/lib/themes'

export const metadata: Metadata = {
  title: 'Farmer Profile Dashboard',
  description: 'Farmer Profile',
  generator: 'Farmer Profile',
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  const store = await cookies()
  const preferences = readPreferences(name => store.get(name)?.value)
  return (
    <html lang={preferences.language} suppressHydrationWarning>
      <head>
        <style>{`
html {
  font-family: ${GeistSans.style.fontFamily};
  --font-sans: ${GeistSans.variable};
  --font-mono: ${GeistMono.variable};
}
        `}</style>
      </head>
      <body>
        <ThemeProvider attribute="data-theme" themes={THEMES.map(t => t.id)} defaultTheme="ati" enableSystem={false} storageKey="oan.theme">
          <PreferencesProvider initial={preferences}>{children}</PreferencesProvider>
        </ThemeProvider>
      </body>
    </html>
  )
}
