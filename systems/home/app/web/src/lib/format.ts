// Formats communs aux sections de la home (nombres, durées relatives), en français.

const integer = new Intl.NumberFormat("fr-FR");

export const formatCount = (value: number) => integer.format(Math.round(value));

const relative = new Intl.RelativeTimeFormat("fr", { numeric: "auto" });

/** « il y a 4 minutes », « hier »… */
export function formatAgo(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "jamais";
  const minutes = Math.round((new Date(iso).getTime() - now) / 60000);
  if (Math.abs(minutes) < 60) return relative.format(minutes, "minute");
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 48) return relative.format(hours, "hour");
  return relative.format(Math.round(hours / 24), "day");
}

const day = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric" });

/** « 26 octobre 2026 », depuis une date ISO (AAAA-MM-JJ). */
export const formatDay = (iso: string) => day.format(new Date(`${iso}T12:00:00`));
