import Link from "next/link"
import { cookies } from "next/headers"
import { translate } from "@/lib/i18n"
import { readPreferences } from "@/lib/preferences"

export const dynamic = "force-dynamic"

// Shown by proxy.ts when IAM cannot be reached to check the session.
export default async function Page() {
  const store = await cookies()
  const { language } = readPreferences(name => store.get(name)?.value)
  const tx = (text: string) => translate(language, text)
  return <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
    <div role="alert" className="max-w-md rounded-xl border bg-white p-6 text-center">
      <h1 className="text-lg font-semibold text-slate-900">{tx("Sign-in is unavailable")}</h1>
      <p className="mt-2 text-sm text-slate-600">{tx("We could not reach the sign-in service to check your session. Try again in a moment.")}</p>
      <div className="mt-5 flex justify-center gap-3">
        <Link href="/" className="rounded-lg bg-slate-900 px-3 py-2 text-sm text-white">{tx("Try again")}</Link>
        <form method="post" action="/api/auth/logout"><button type="submit" className="rounded-lg border px-3 py-2 text-sm">{tx("Sign out")}</button></form>
      </div>
    </div>
  </main>
}
