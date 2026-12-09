import Link from "next/link";

const CITIES = ["Kolkata", "Delhi", "Mumbai"];

export function PublicFooter() {
  return (
    <footer className="border-t border-slate-900/10 dark:border-white/10 bg-[#F4F7FB]/90 dark:bg-[#070B14]/90">
      <div className="max-w-[1200px] mx-auto px-4 sm:px-8 py-12 space-y-8">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-1.5">
            <p className="text-[16px] font-bold text-slate-900 dark:text-white">AETHER</p>
            <p className="text-[14px] text-slate-600 dark:text-[#9AA6B8]">
              Urban air quality monitoring and 72-hour forecasting for Indian cities.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-6 text-[14px]">
            <Link href="/about" className="text-slate-700 dark:text-[#B6C0D0] hover:text-slate-900 dark:hover:text-white transition-colors duration-200">
              About
            </Link>
            <Link href="/about#methodology" className="text-slate-700 dark:text-[#B6C0D0] hover:text-slate-900 dark:hover:text-white transition-colors duration-200">
              Methodology
            </Link>
            <Link href="/about#privacy" className="text-slate-700 dark:text-[#B6C0D0] hover:text-slate-900 dark:hover:text-white transition-colors duration-200">
              Privacy
            </Link>
            <Link href="/about#contact" className="text-slate-700 dark:text-[#B6C0D0] hover:text-slate-900 dark:hover:text-white transition-colors duration-200">
              Contact
            </Link>
          </div>
        </div>

        <div className="pt-6 border-t border-slate-900/10 dark:border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-[14px] text-slate-600 dark:text-[#9AA6B8]">
          <p>
            Data sources: CPCB, WAQI, Open-Meteo, and OpenStreetMap contributors.
          </p>
          <div className="flex items-center gap-4">
            <span>Cities:</span>
            {CITIES.map((c) => (
              <Link
                key={c}
                href={`/dashboard?city=${encodeURIComponent(c)}`}
                className="text-slate-800 dark:text-[#B6C0D0] hover:text-slate-900 dark:hover:text-white transition-colors duration-200"
              >
                {c}
              </Link>
            ))}
          </div>
        </div>
      </div>
    </footer>
  );
}
