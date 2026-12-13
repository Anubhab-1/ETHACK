"use client";

import Link from "next/link";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="min-h-screen bg-[var(--surface)] text-[var(--text-primary)] flex items-center justify-center p-6">
      <div className="max-w-md w-full rounded-2xl border border-red-500/30 bg-[var(--surface-card)] backdrop-blur-xl p-8 text-center space-y-5 shadow-2xl">
        <div className="text-4xl">⚠️</div>
        <div className="space-y-2">
          <h1 className="text-xl font-bold text-[var(--text-primary)]">Telemetry View Interrupted</h1>
          <p className="text-xs text-[var(--text-muted)] leading-relaxed">
            {error?.message || "An unexpected client error occurred while rendering this view."}
          </p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2.5 justify-center pt-2">
          <button
            onClick={() => reset()}
            className="px-4 py-2.5 rounded-xl bg-orange-600 dark:bg-orange-500 hover:bg-orange-500 dark:hover:bg-orange-400 text-xs font-bold text-white cursor-pointer transition-colors"
          >
            Try Again
          </button>
          <Link
            href="/dashboard"
            className="px-4 py-2.5 rounded-xl bg-slate-900/5 dark:bg-white/5 hover:bg-slate-900/10 dark:hover:bg-white/10 border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-secondary)] transition-colors"
          >
            Open Situation Room
          </Link>
        </div>
      </div>
    </div>
  );
}
