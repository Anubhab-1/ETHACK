"use client";

import { useState, useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { X, ShieldCheck, KeyRound, LogIn } from "lucide-react";
import { api } from "@/lib/api";

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const DEMO_ACCOUNTS = [
  { label: "Commissioner", email: "commissioner@aether.cv", pass: "aether-comm-2026", color: "text-indigo-300 border-indigo-500/30 bg-indigo-500/10" },
  { label: "Field Officer", email: "officer@aether.cv", pass: "aether-field-2026", color: "text-emerald-300 border-emerald-500/30 bg-emerald-500/10" },
  { label: "Citizen", email: "citizen@aether.cv", pass: "aether-citizen-2026", color: "text-rose-300 border-rose-500/30 bg-rose-500/10" },
];

export function AuthModal({ isOpen, onClose }: AuthModalProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("commissioner@aether.cv");
  const [password, setPassword] = useState("aether-comm-2026");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res =
        mode === "register"
          ? await api.register(name, email, password)
          : await api.login(email, password);
      onClose();
      if (res.role === "citizen" && pathname === "/operations") {
        router.push("/citizen");
      } else if (
        (res.role === "commissioner" || res.role === "field_officer") &&
        (pathname === "/" || pathname === "/citizen")
      ) {
        router.push("/operations");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[10050] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-white/10 bg-[#080d16] p-5 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-orange-500/15 border border-orange-500/30 flex items-center justify-center text-orange-400">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white">AETHER Role Sign-In</h2>
              <p className="text-[11px] text-slate-400">Authenticate for RBAC-protected actions</p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close sign-in modal"
            className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-white/[0.04] border border-white/10">
          <button
            type="button"
            onClick={() => { setMode("login"); setError(null); }}
            className={`py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
              mode === "login" ? "bg-orange-500 text-white" : "text-slate-400 hover:text-white"
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("register");
              setEmail("");
              setPassword("");
              setError(null);
            }}
            className={`py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
              mode === "register" ? "bg-orange-500 text-white" : "text-slate-400 hover:text-white"
            }`}
          >
            Create Account
          </button>
        </div>

        {/* 1-Click Role Switcher for Demo / Testing */}
        {mode === "login" && (
          <div className="space-y-1.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Quick-Fill Role</p>
            <div className="grid grid-cols-3 gap-2">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  onClick={() => {
                    setEmail(acc.email);
                    setPassword(acc.pass);
                    setError(null);
                  }}
                  className={`px-2 py-1.5 rounded-lg border text-[11px] font-semibold transition-all cursor-pointer ${acc.color}`}
                >
                  {acc.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {error && (
          <div className="p-2.5 rounded-lg bg-rose-950/40 border border-rose-500/40 text-rose-300 text-xs">
            ⚠️ {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3">
          {mode === "register" && (
            <div>
              <label className="text-[11px] text-slate-400 font-semibold block mb-1">Full Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                placeholder="Your name"
                className="w-full bg-gray-900 border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-orange-500"
              />
            </div>
          )}
          <div>
            <label className="text-[11px] text-slate-400 font-semibold block mb-1">Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="w-full bg-gray-900 border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-orange-500"
            />
          </div>
          <div>
            <label className="text-[11px] text-slate-400 font-semibold block mb-1">Password</label>
            <div className="relative">
              <KeyRound className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-2.5" />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="w-full bg-gray-900 border border-white/10 rounded-lg pl-8 pr-3 py-2 text-xs text-white focus:outline-none focus:border-orange-500"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-xl bg-orange-500 hover:bg-orange-400 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 transition-colors"
          >
            <LogIn className="w-3.5 h-3.5" />
            {loading ? "Signing in..." : "Sign In"}
          </button>
        </form>
      </div>
    </div>
  );
}
