/**
 * Validate post-login redirect targets so only same-origin relative paths are allowed.
 */
export function sanitizeNextPath(raw: string | null | undefined, fallback = "/citizen"): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/")) return fallback;

  const rejectUnsafe = (val: string) =>
    val.startsWith("//") ||
    val.startsWith("/\\") ||
    val.includes("\\") ||
    val.includes(":") ||
    /[\x00-\x1f\x7f]/.test(val);

  if (rejectUnsafe(trimmed)) return fallback;

  try {
    const decoded = decodeURIComponent(trimmed);
    if (!decoded.startsWith("/") || rejectUnsafe(decoded)) return fallback;
  } catch {
    return fallback;
  }

  return trimmed;
}
