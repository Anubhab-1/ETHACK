"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, Eye, EyeOff, Loader2, ShieldCheck } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/AuthContext";
import { sanitizeNextPath } from "@/lib/redirect";
import { AtmosphericBackdrop } from "@/components/AtmosphericBackdrop";

interface AuthSplitFormProps {
  mode: "login" | "signup";
}

function resolvePostAuthPath(role: string, nextParam: string | null): string {
  const safeNext = sanitizeNextPath(nextParam, "");
  if (safeNext) {
    return safeNext;
  }
  if (role === "commissioner" || role === "field_officer") {
    return "/operations";
  }
  return "/citizen";
}

function getStrengthHint(password: string): { label: string; colorClass: string } {
  if (!password) return { label: "Use 10 to 128 characters.", colorClass: "text-text-muted" };
  if (password.length < 10) {
    return {
      label: `${10 - password.length} more character${10 - password.length === 1 ? "" : "s"} needed (min 10).`,
      colorClass: "text-amber-600 dark:text-amber-400",
    };
  }
  if (password.length >= 14) {
    return { label: "Strong passphrase length.", colorClass: "text-emerald-700 dark:text-emerald-400" };
  }
  return { label: "Good length (10+ characters).", colorClass: "text-emerald-700 dark:text-emerald-400" };
}

export function AuthSplitForm({ mode }: AuthSplitFormProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { login, signup } = useAuth();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [mfaRequired, setMfaRequired] = useState(false);
  const [mfaCode, setMfaCode] = useState("");
  const [forgotOpen, setForgotOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [resetNewPassword, setResetNewPassword] = useState("");
  const [resetMessage, setResetMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sceneCity, setSceneCity] = useState<"Kolkata" | "Delhi" | "Mumbai">("Kolkata");

  const nextParam = searchParams.get("next") || searchParams.get("returnTo");
  const isSignup = mode === "signup";
  const strength = getStrengthHint(password);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      setError("Please enter a valid email address.");
      return;
    }
    if (isSignup && !name.trim()) {
      setError("Please enter your full name.");
      return;
    }
    if (password.length < 10 || password.length > 128) {
      setError("Password must be between 10 and 128 characters.");
      return;
    }

    setSubmitting(true);
    try {
      const user = isSignup
        ? await signup(name.trim(), trimmedEmail, password)
        : await login(
            trimmedEmail,
            password,
            mfaRequired && mfaCode.trim().length === 6 ? mfaCode.trim() : undefined,
            mfaRequired && mfaCode.trim().includes("-") ? mfaCode.trim() : undefined
          );
      router.push(resolvePostAuthPath(user.role, nextParam));
    } catch (err) {
      if ((err as { mfaRequired?: boolean })?.mfaRequired) {
        setMfaRequired(true);
        setError("Two-factor authentication is enabled. Enter your 6-digit TOTP or recovery code.");
      } else {
        setError(err instanceof Error ? err.message : "Authentication failed.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface text-text-primary grid grid-cols-1 lg:grid-cols-12">
      {/* Left: Form Column */}
      <main className="lg:col-span-6 flex flex-col justify-between px-6 sm:px-12 py-8 sm:py-12">
        <div className="flex items-center justify-between">
          <Link
            href="/"
            className="text-[18px] font-bold tracking-tight text-text-primary hover:opacity-80 transition-opacity"
          >
            AETHER
          </Link>
          <Link
            href="/"
            className="text-[14px] font-medium text-text-secondary hover:text-text-primary transition-colors"
          >
            Back to home
          </Link>
        </div>

        <div className="w-full max-w-md mx-auto my-10 space-y-6">
          <div className="space-y-2">
            <h1 className="text-[30px] sm:text-[34px] font-bold tracking-tight text-text-primary">
              {isSignup ? "Create your account" : "Sign in to AETHER"}
            </h1>
            <p className="text-[15px] text-text-secondary leading-relaxed">
              {isSignup
                ? "Report local pollution incidents, upvote community alerts, and track your ward."
                : "Sign in to report local incidents or access your municipal workspace."}
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="p-3.5 rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300 text-[14px] font-medium"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {isSignup && (
              <div className="space-y-1.5">
                <label htmlFor="auth-name" className="block text-[14px] font-medium text-text-primary">
                  Full name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  autoComplete="name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Aarav Sen"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-border-subtle bg-surface-2 text-[15px] text-text-primary placeholder:text-text-muted focus:outline-none focus:border-border-hover"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="auth-email" className="block text-[14px] font-medium text-text-primary">
                Email address
              </label>
              <input
                id="auth-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full px-3.5 py-2.5 rounded-xl border border-border-subtle bg-surface-2 text-[15px] text-text-primary placeholder:text-text-muted focus:outline-none focus:border-border-hover"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="auth-password" className="block text-[14px] font-medium text-text-primary">
                  Password
                </label>
                {!isSignup && (
                  <button
                    type="button"
                    onClick={() => setForgotOpen((v) => !v)}
                    className="text-[13px] font-medium text-text-secondary hover:text-text-primary cursor-pointer"
                  >
                    Forgot password?
                  </button>
                )}
              </div>

              <div className="relative">
                <input
                  id="auth-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete={isSignup ? "new-password" : "current-password"}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 10 characters"
                  className="w-full pl-3.5 pr-11 py-2.5 rounded-xl border border-border-subtle bg-surface-2 text-[15px] text-text-primary placeholder:text-text-muted focus:outline-none focus:border-border-hover"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-text-muted hover:text-text-primary cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              {isSignup && (
                <p className={`text-[13px] ${strength.colorClass}`}>{strength.label}</p>
              )}
            </div>

            {mfaRequired && !isSignup && (
              <div className="space-y-1.5">
                <label htmlFor="auth-mfa" className="block text-[14px] font-medium text-text-primary">
                  MFA or Recovery Code
                </label>
                <input
                  id="auth-mfa"
                  type="text"
                  autoComplete="one-time-code"
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                  placeholder="6-digit code or XXXX-XXXX recovery code"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-border-subtle bg-surface-2 text-[15px] text-text-primary placeholder:text-text-muted focus:outline-none focus:border-border-hover"
                />
              </div>
            )}

            {forgotOpen && !isSignup && (
              <div className="p-3.5 rounded-xl border border-border-subtle bg-surface-elevated space-y-2.5 text-[13px] text-text-secondary">
                <p className="font-semibold text-text-primary">Reset password</p>
                <div className="flex gap-2">
                  <input
                    type="email"
                    value={resetEmail || email}
                    onChange={(e) => setResetEmail(e.target.value)}
                    placeholder="Account email"
                    aria-label="Reset account email"
                    className="flex-1 px-2.5 py-1.5 rounded-lg border border-border-subtle bg-surface-2 text-xs text-text-primary"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      setResetMessage(null);
                      try {
                        await api.requestPasswordReset((resetEmail || email).trim().toLowerCase());
                        setResetMessage("If that account exists, a 15-minute reset token was sent.");
                      } catch (e) {
                        setResetMessage(e instanceof Error ? e.message : "Reset request failed");
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg bg-orange-500/20 border border-orange-500/35 text-xs font-semibold text-orange-800 dark:text-orange-300 cursor-pointer"
                  >
                    Send token
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={resetToken}
                    onChange={(e) => setResetToken(e.target.value)}
                    placeholder="Reset token"
                    aria-label="Reset token"
                    className="px-2.5 py-1.5 rounded-lg border border-border-subtle bg-surface-2 text-xs text-text-primary"
                  />
                  <input
                    type="password"
                    value={resetNewPassword}
                    onChange={(e) => setResetNewPassword(e.target.value)}
                    placeholder="New password (min 10 chars)"
                    aria-label="New password"
                    className="px-2.5 py-1.5 rounded-lg border border-border-subtle bg-surface-2 text-xs text-text-primary"
                  />
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    setResetMessage(null);
                    try {
                      await api.confirmPasswordReset(resetToken.trim(), resetNewPassword);
                      setResetMessage("Password updated. You can now sign in with your new password.");
                    } catch (e) {
                      setResetMessage(e instanceof Error ? e.message : "Reset confirmation failed");
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg border border-border-subtle hover:border-orange-500/40 text-xs font-semibold text-text-primary cursor-pointer"
                >
                  Confirm reset
                </button>
                {resetMessage && <p className="text-xs text-text-primary">{resetMessage}</p>}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-full text-[15px] font-semibold text-[#1A0F00] shadow-md hover:opacity-95 transition-opacity disabled:opacity-60 cursor-pointer"
              style={{ background: "linear-gradient(135deg, #FBBF24 0%, #F97316 100%)" }}
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{isSignup ? "Creating account..." : "Signing in..."}</span>
                </>
              ) : (
                <>
                  <span>{isSignup ? "Create account" : "Sign in"}</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          <p className="text-[14px] text-text-secondary text-center">
            {isSignup ? (
              <>
                Already have an account?{" "}
                <Link
                  href={nextParam ? `/login?next=${encodeURIComponent(nextParam)}` : "/login"}
                  className="font-semibold text-text-primary hover:underline"
                >
                  Sign in
                </Link>
              </>
            ) : (
              <>
                New to AETHER?{" "}
                <Link
                  href={nextParam ? `/signup?next=${encodeURIComponent(nextParam)}` : "/signup"}
                  className="font-semibold text-text-primary hover:underline"
                >
                  Create an account
                </Link>
              </>
            )}
          </p>
        </div>

        <p className="text-[13px] text-text-muted text-center lg:text-left">
          Protected by httpOnly cookie sessions and CSRF validation.
        </p>
      </main>

      {/* Right: Atmospheric Branded Panel */}
      <aside
        className="hidden lg:flex lg:col-span-6 flex-col justify-between p-12 text-white relative overflow-hidden bg-[#050914]"
      >
        <AtmosphericBackdrop
          city={sceneCity}
          aqi={135}
          windSpeed={8}
          color="#F59E0B"
          isDark={true}
          variant="hero"
        />

        <div className="relative z-10 flex items-center justify-between gap-4">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full border border-white/15 bg-[#091020]/70 backdrop-blur-md text-[13px] font-medium text-[#CBD5E1]">
            <ShieldCheck className="w-4 h-4 text-amber-400" />
            <span>Urban Air Quality Intelligence</span>
          </div>

          <div className="inline-flex items-center gap-1 p-1 rounded-full border border-white/15 bg-[#091020]/70 backdrop-blur-md">
            {(["Kolkata", "Delhi", "Mumbai"] as const).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setSceneCity(c)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors cursor-pointer ${
                  sceneCity === c ? "bg-amber-400 text-[#1A0F00]" : "text-[#CBD5E1] hover:text-white"
                }`}
              >
                {c}
              </button>
            ))}
          </div>
        </div>

        <div className="relative z-10 space-y-4 max-w-md">
          <h2 className="font-editorial text-[38px] font-semibold tracking-tight leading-tight text-white">
            Cleaner air starts with{" "}
            <span className="italic font-normal text-amber-300">shared visibility.</span>
          </h2>
          <p className="text-[16px] text-[#CBD5E1] leading-relaxed">
            Residents report local smoke and dust in seconds. Municipal teams verify hotspots, coordinate field dispatch, and track impact across wards.
          </p>
        </div>

        <div className="relative z-10 rounded-2xl border border-white/14 bg-[#091020]/72 backdrop-blur-xl p-5 max-w-md space-y-1.5 shadow-[0_20px_50px_rgba(0,0,0,0.45)]">
          <p className="text-[14px] font-semibold text-white">Public telemetry stays open</p>
          <p className="text-[13px] text-[#CBD5E1] leading-relaxed">
            Live AQI maps, ward forecasts, and community feeds remain readable without signing in.
          </p>
        </div>
      </aside>
    </div>
  );
}
