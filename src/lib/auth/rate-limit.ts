/**
 * Einfache Bremse gegen Durchprobieren (im Speicher des App-Containers).
 * Reicht für eine Instanz = ein Container; nach einem Neustart beginnt die Zählung neu.
 */
interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();

function sweep(now: number) {
  if (buckets.size < 5000) return;
  for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
}

/** Ist der Schlüssel gerade gesperrt? Liefert die Wartezeit in Sekunden oder 0. */
export function blockedFor(key: string, max: number): number {
  const b = buckets.get(key);
  const now = Date.now();
  if (!b || b.resetAt <= now) return 0;
  return b.count >= max ? Math.ceil((b.resetAt - now) / 1000) : 0;
}

/** Zählt einen Fehlversuch. */
export function recordFailure(key: string, windowMs: number): void {
  const now = Date.now();
  sweep(now);
  const b = buckets.get(key);
  if (!b || b.resetAt <= now) buckets.set(key, { count: 1, resetAt: now + windowMs });
  else b.count++;
}

export function resetFailures(key: string): void {
  buckets.delete(key);
}

export function waitMessage(seconds: number): string {
  const min = Math.ceil(seconds / 60);
  return `Zu viele Fehlversuche. Bitte in ${min} Minute${min === 1 ? "" : "n"} erneut versuchen.`;
}

// Grenzwerte
export const LOGIN_MAX_PER_IP = 10;
export const LOGIN_MAX_PER_ACCOUNT = 5;
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;
export const CODE_MAX_PER_ACCOUNT = 5;
export const CODE_WINDOW_MS = 15 * 60 * 1000;
