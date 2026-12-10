import Link from "next/link";
import { PublicHeader } from "@/components/PublicHeader";
import { PublicFooter } from "@/components/PublicFooter";

export const metadata = {
  title: "Privacy & Data Handling — AETHER",
  description:
    "How AETHER handles location lookups, alert subscriptions, session cookies, and citizen incident reports.",
};

export default function PrivacyPage() {
  return (
    <div className="min-h-screen flex flex-col bg-[#EBF1F8] dark:bg-[#050914] text-slate-900 dark:text-white">
      <PublicHeader />
      <main className="flex-1 max-w-3xl mx-auto w-full px-4 sm:px-8 py-10 sm:py-14 space-y-6">
        <div className="space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-amber-600 dark:text-amber-300">
            Data Governance &amp; DPDP Alignment
          </p>
          <h1 className="text-3xl font-bold tracking-tight">Privacy &amp; Data Handling</h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            AETHER is built as a civic air-quality decision platform. We collect only the minimum data needed to deliver ward telemetry, commute exposure insights, and opt-in alerts.
          </p>
        </div>

        <section className="rounded-2xl border border-slate-900/10 dark:border-white/12 bg-white/80 dark:bg-[#0B1325]/80 p-5 sm:p-6 space-y-4 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
          <div>
            <h2 className="font-bold text-slate-900 dark:text-white">1. Location &amp; GPS Lookups</h2>
            <p className="mt-1">
              Using &ldquo;Use my location&rdquo; is strictly opt-in. Your coordinates are used on-demand to match the nearest monitoring ward or fetch live Copernicus CAMS air quality, and are not stored as a continuous location history.
            </p>
          </div>
          <div>
            <h2 className="font-bold text-slate-900 dark:text-white">2. Alert Subscriptions &amp; Accounts</h2>
            <p className="mt-1">
              Email addresses or phone numbers entered for hyperlocal AQI alerts are used solely to dispatch threshold notifications and scheduled morning commute digests. Passwords are salted and hashed, and session tokens use HTTP-only cookies that you can revoke anytime in{" "}
              <Link href="/account" className="text-amber-600 dark:text-amber-300 underline">
                Account &amp; Sessions
              </Link>.
            </p>
          </div>
          <div>
            <h2 className="font-bold text-slate-900 dark:text-white">3. Citizen Incident Reports</h2>
            <p className="mt-1">
              Submitted reports and optional photos are associated with the selected municipal ward for operational triage. Exact personal device coordinates are never published publicly.
            </p>
          </div>
          <div>
            <h2 className="font-bold text-slate-900 dark:text-white">4. Local Browser Preferences</h2>
            <p className="mt-1">
              Recent ward searches, pinned global cities, theme selection, and Personal Exposure Twin commute sliders are stored locally in your browser via <code className="text-xs px-1.5 py-0.5 rounded bg-black/5 dark:bg-white/10">localStorage</code>.
            </p>
          </div>
        </section>
      </main>
      <PublicFooter />
    </div>
  );
}
