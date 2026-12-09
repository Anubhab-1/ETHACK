"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { useAether, SUPPORTED_CITIES } from "@/lib/AetherContext";
import { useAuth } from "@/lib/AuthContext";
import { api, UserSessionItem } from "@/lib/api";
import { Bookmark, CheckCircle2, KeyRound, ShieldCheck, Smartphone, Trash2 } from "lucide-react";

export default function AccountPage() {
  const {
    city,
    setCity,
    savedLocations,
    toggleSavedLocation,
    aqiThreshold,
    setAqiThreshold,
    preferredLang,
    setPreferredLang,
  } = useAether();
  const { user, refreshUser } = useAuth();

  const [sessions, setSessions] = useState<UserSessionItem[]>([]);
  const [sessionsError, setSessionsError] = useState<string | null>(null);
  const [sessionsBusy, setSessionsBusy] = useState(false);
  const [phoneInput, setPhoneInput] = useState("");
  const [verifyToken, setVerifyToken] = useState("");
  const [verifyStatus, setVerifyStatus] = useState<string | null>(null);

  const [mfaEnrollData, setMfaEnrollData] = useState<{
    secret: string;
    otpauth_uri: string;
    recovery_codes: string[];
  } | null>(null);
  const [mfaCodeInput, setMfaCodeInput] = useState("");
  const [mfaStatus, setMfaStatus] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [pwStatus, setPwStatus] = useState<string | null>(null);

  const loadSessions = useCallback(async () => {
    if (!user) return;
    setSessionsError(null);
    try {
      const res = await api.listSessions();
      setSessions(res.sessions || []);
    } catch (e) {
      setSessionsError(e instanceof Error ? e.message : "Failed to load active sessions.");
    }
  }, [user]);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  return (
    <AppShell>
      <div className="p-4 sm:p-6 max-w-4xl mx-auto space-y-6">
        <div className="border-b border-border-subtle pb-4">
          <h1 className="text-xl font-bold text-text-primary tracking-tight">Account & Preferences</h1>
          <p className="text-xs text-text-muted mt-0.5">
            Saved cities, alert thresholds, verification, two-factor authentication, and active sessions.
          </p>
        </div>

        {/* Citizen Preferences & Saved Locations (Works without sign-in) */}
        <section aria-labelledby="prefs-heading" className="glass-card p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Bookmark size={16} className="text-orange-500" />
            <h2 id="prefs-heading" className="text-sm font-bold text-text-primary">
              Saved Locations & Alert Preferences
            </h2>
          </div>

          <div className="space-y-2">
            <p className="text-xs text-text-muted">Saved cities (click to save or switch active city):</p>
            <div className="flex flex-wrap gap-2">
              {SUPPORTED_CITIES.map((c) => {
                const isSaved = savedLocations.includes(c);
                return (
                  <div key={c} className="inline-flex items-center rounded-lg border border-border-subtle bg-surface-elevated overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setCity(c)}
                      className={`px-3 py-1.5 text-xs font-medium cursor-pointer ${
                        city === c ? "bg-orange-500/20 text-orange-700 dark:text-orange-300 font-semibold" : "text-text-primary"
                      }`}
                    >
                      {c}
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleSavedLocation(c)}
                      aria-label={isSaved ? `Remove ${c} from saved locations` : `Save ${c}`}
                      aria-pressed={isSaved}
                      className={`px-2 py-1.5 border-l border-border-subtle cursor-pointer ${
                        isSaved ? "text-orange-500" : "text-text-muted hover:text-text-primary"
                      }`}
                    >
                      <Bookmark size={12} fill={isSaved ? "currentColor" : "none"} />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <div>
              <label htmlFor="aqi-threshold-select" className="block text-xs font-medium text-text-secondary mb-1">
                Personal AQI Alert Threshold ({aqiThreshold})
              </label>
              <select
                id="aqi-threshold-select"
                value={aqiThreshold}
                onChange={(e) => setAqiThreshold(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg border border-border-subtle bg-surface-2 text-xs text-text-primary"
              >
                <option value={100}>100 — Moderate</option>
                <option value={150}>150 — Poor (Sensitive Groups)</option>
                <option value={200}>200 — Poor</option>
                <option value={300}>300 — Very Poor</option>
                <option value={400}>400 — Severe</option>
              </select>
            </div>

            <div>
              <label htmlFor="pref-lang-select" className="block text-xs font-medium text-text-secondary mb-1">
                Advisory Language
              </label>
              <select
                id="pref-lang-select"
                value={preferredLang}
                onChange={(e) => setPreferredLang(e.target.value as "en" | "bn" | "hi")}
                className="w-full px-3 py-2 rounded-lg border border-border-subtle bg-surface-2 text-xs text-text-primary"
              >
                <option value="en">English</option>
                <option value="bn">Bengali (বাংলা)</option>
                <option value="hi">Hindi (हिन्दी)</option>
              </select>
            </div>
          </div>
        </section>

        {!user ? (
          <section className="glass-card p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-bold text-text-primary">Account Security</h2>
              <p className="text-xs text-text-muted mt-0.5">
                Sign in to manage email/phone verification, two-factor authentication (MFA), and active sessions.
              </p>
            </div>
            <Link
              href="/login?next=/account"
              className="px-4 py-2 rounded-lg bg-orange-500 text-white text-xs font-semibold hover:opacity-90"
            >
              Sign in
            </Link>
          </section>
        ) : (
          <>
            {/* Verification */}
            <section aria-labelledby="verify-heading" className="glass-card p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <CheckCircle2 size={16} className="text-emerald-500" />
                  <h2 id="verify-heading" className="text-sm font-bold text-text-primary">
                    Email & Phone Verification
                  </h2>
                </div>
                <span className="text-xs font-mono text-text-muted">Role: {user.role}</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-lg border border-border-subtle bg-surface-elevated flex items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-text-primary">{user.email}</p>
                    <p className="text-text-muted">{user.email_verified ? "Verified" : "Not verified"}</p>
                  </div>
                  {!user.email_verified && (
                    <button
                      type="button"
                      onClick={async () => {
                        setVerifyStatus(null);
                        try {
                          await api.requestVerification("email");
                          setVerifyStatus("Email verification token issued.");
                        } catch (e) {
                          setVerifyStatus(e instanceof Error ? e.message : "Request failed");
                        }
                      }}
                      className="px-2.5 py-1 rounded bg-orange-500/20 text-orange-700 dark:text-orange-300 font-semibold cursor-pointer"
                    >
                      Verify email
                    </button>
                  )}
                </div>

                <div className="p-3 rounded-lg border border-border-subtle bg-surface-elevated space-y-2">
                  <p className="font-semibold text-text-primary">
                    Phone: {user.phone_number || "Not set"} ({user.phone_verified ? "Verified" : "Unverified"})
                  </p>
                  <div className="flex gap-2">
                    <input
                      type="tel"
                      value={phoneInput}
                      onChange={(e) => setPhoneInput(e.target.value)}
                      placeholder="+919876543210"
                      aria-label="Phone number"
                      className="flex-1 px-2 py-1 rounded border border-border-subtle bg-surface-2 text-xs text-text-primary"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        setVerifyStatus(null);
                        try {
                          await api.requestVerification("phone", phoneInput);
                          setVerifyStatus("Phone verification code issued.");
                        } catch (e) {
                          setVerifyStatus(e instanceof Error ? e.message : "Request failed");
                        }
                      }}
                      className="px-2.5 py-1 rounded bg-orange-500/20 text-orange-700 dark:text-orange-300 font-semibold cursor-pointer"
                    >
                      Send code
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 items-center">
                <input
                  type="text"
                  value={verifyToken}
                  onChange={(e) => setVerifyToken(e.target.value)}
                  placeholder="Enter verification token"
                  aria-label="Verification token"
                  className="px-3 py-1.5 rounded-lg border border-border-subtle bg-surface-2 text-xs text-text-primary"
                />
                <button
                  type="button"
                  onClick={async () => {
                    setVerifyStatus(null);
                    try {
                      await api.confirmVerification(verifyToken.trim());
                      setVerifyStatus("Verification confirmed.");
                      await refreshUser();
                    } catch (e) {
                      setVerifyStatus(e instanceof Error ? e.message : "Invalid token");
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg border border-border-subtle hover:border-orange-500/40 text-xs font-semibold text-text-primary cursor-pointer"
                >
                  Confirm token
                </button>
                {verifyStatus && <span className="text-xs text-text-secondary">{verifyStatus}</span>}
              </div>
            </section>

            {/* Two-Factor Authentication */}
            <section aria-labelledby="mfa-heading" className="glass-card p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ShieldCheck size={16} className="text-indigo-400" />
                  <h2 id="mfa-heading" className="text-sm font-bold text-text-primary">
                    Two-Factor Authentication (TOTP MFA)
                  </h2>
                </div>
                <span className="text-xs font-mono text-text-muted">
                  {user.mfa_enabled ? "Enabled" : "Disabled"}
                </span>
              </div>

              {!user.mfa_enabled && !mfaEnrollData && (
                <button
                  type="button"
                  onClick={async () => {
                    setMfaStatus(null);
                    try {
                      const res = await api.enrollMfa();
                      setMfaEnrollData(res);
                    } catch (e) {
                      setMfaStatus(e instanceof Error ? e.message : "Enrollment failed");
                    }
                  }}
                  className="px-3.5 py-2 rounded-lg bg-indigo-500/20 border border-indigo-500/35 text-xs font-semibold text-indigo-800 dark:text-indigo-300 cursor-pointer"
                >
                  Enable TOTP MFA
                </button>
              )}

              {mfaEnrollData && (
                <div className="p-3.5 rounded-xl border border-border-subtle bg-surface-elevated space-y-2.5 text-xs">
                  <p className="font-semibold text-text-primary">Add this secret to your authenticator app:</p>
                  <p className="font-mono break-all text-text-primary bg-surface-2 p-2 rounded">{mfaEnrollData.secret}</p>
                  <p className="text-text-muted break-all">{mfaEnrollData.otpauth_uri}</p>
                  <div>
                    <p className="font-semibold text-text-primary mb-1">Save these single-use recovery codes:</p>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 font-mono text-[11px]">
                      {mfaEnrollData.recovery_codes.map((c) => (
                        <span key={c} className="px-2 py-1 rounded bg-surface-2 border border-border-subtle">{c}</span>
                      ))}
                    </div>
                  </div>
                  <div className="flex gap-2 pt-1">
                    <input
                      type="text"
                      value={mfaCodeInput}
                      onChange={(e) => setMfaCodeInput(e.target.value)}
                      placeholder="6-digit TOTP code"
                      aria-label="6-digit TOTP code"
                      className="px-2.5 py-1.5 rounded-lg border border-border-subtle bg-surface-2 text-xs text-text-primary"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        setMfaStatus(null);
                        try {
                          await api.confirmMfa(mfaCodeInput.trim());
                          setMfaEnrollData(null);
                          setMfaCodeInput("");
                          setMfaStatus("MFA enabled.");
                          await refreshUser();
                        } catch (e) {
                          setMfaStatus(e instanceof Error ? e.message : "Invalid code");
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-500/35 text-xs font-semibold text-emerald-800 dark:text-emerald-300 cursor-pointer"
                    >
                      Confirm & Activate
                    </button>
                  </div>
                </div>
              )}

              {mfaStatus && <p className="text-xs text-text-secondary">{mfaStatus}</p>}
            </section>

            {/* Active Sessions */}
            <section aria-labelledby="sessions-heading" className="glass-card p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Smartphone size={16} className="text-sky-400" />
                  <h2 id="sessions-heading" className="text-sm font-bold text-text-primary">
                    Active Sessions
                  </h2>
                </div>
                <button
                  type="button"
                  disabled={sessionsBusy}
                  onClick={async () => {
                    setSessionsBusy(true);
                    setSessionsError(null);
                    try {
                      await api.revokeAllSessions();
                      await refreshUser();
                    } catch (e) {
                      setSessionsError(e instanceof Error ? e.message : "Failed to sign out all devices.");
                    } finally {
                      setSessionsBusy(false);
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg border border-rose-500/40 text-xs font-semibold text-rose-600 dark:text-rose-400 cursor-pointer disabled:opacity-50"
                >
                  Sign out all devices
                </button>
              </div>

              {sessionsError && (
                <p role="alert" className="text-xs text-rose-500">{sessionsError}</p>
              )}

              {sessions.length === 0 ? (
                <p className="text-xs text-text-muted">No active tracked refresh sessions.</p>
              ) : (
                <div className="space-y-2">
                  {sessions.map((s) => (
                    <div
                      key={s.id}
                      className="flex items-center justify-between gap-3 p-3 rounded-lg border border-border-subtle bg-surface-elevated text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-mono text-text-primary truncate">{s.ip_address || "Unknown IP"}</p>
                        <p className="text-[11px] text-text-muted truncate">{s.user_agent || "Browser session"}</p>
                      </div>
                      <button
                        type="button"
                        disabled={sessionsBusy}
                        onClick={async () => {
                          setSessionsBusy(true);
                          setSessionsError(null);
                          try {
                            await api.revokeSession(s.id);
                            await loadSessions();
                          } catch (e) {
                            setSessionsError(e instanceof Error ? e.message : "Failed to revoke session.");
                          } finally {
                            setSessionsBusy(false);
                          }
                        }}
                        aria-label={`Revoke session ${s.id}`}
                        className="p-1.5 rounded text-rose-500 hover:bg-rose-500/10 cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Change Password */}
            <section aria-labelledby="pw-heading" className="glass-card p-5 space-y-3">
              <div className="flex items-center gap-2">
                <KeyRound size={16} className="text-amber-500" />
                <h2 id="pw-heading" className="text-sm font-bold text-text-primary">
                  Change Password
                </h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Current password"
                  aria-label="Current password"
                  className="px-3 py-2 rounded-lg border border-border-subtle bg-surface-2 text-xs text-text-primary"
                />
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="New password (min 10 chars)"
                  aria-label="New password"
                  className="px-3 py-2 rounded-lg border border-border-subtle bg-surface-2 text-xs text-text-primary"
                />
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={async () => {
                    setPwStatus(null);
                    try {
                      await api.changePassword(currentPassword, newPassword);
                      setCurrentPassword("");
                      setNewPassword("");
                      setPwStatus("Password updated.");
                    } catch (e) {
                      setPwStatus(e instanceof Error ? e.message : "Update failed");
                    }
                  }}
                  className="px-3.5 py-1.5 rounded-lg border border-border-subtle hover:border-orange-500/40 text-xs font-semibold text-text-primary cursor-pointer"
                >
                  Update password
                </button>
                {pwStatus && <span className="text-xs text-text-secondary">{pwStatus}</span>}
              </div>
            </section>
          </>
        )}
      </div>
    </AppShell>
  );
}
