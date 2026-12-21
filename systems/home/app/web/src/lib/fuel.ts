import type { Fuel } from "@/gql/graphql";

export const fuelLabels: Record<Fuel, string> = {
  GAZOLE: "Gazole",
  E10: "SP95-E10",
  SP98: "SP98",
  SP95: "SP95",
  E85: "E85",
  GPLC: "GPLc",
};

/** Dans l'ordre du sélecteur : du plus au moins vendu. */
export const fuels = Object.keys(fuelLabels) as Fuel[];

const euro = new Intl.NumberFormat("fr-FR", {
  style: "currency",
  currency: "EUR",
  minimumFractionDigits: 3,
  maximumFractionDigits: 3,
});
const signed = new Intl.NumberFormat("fr-FR", {
  minimumFractionDigits: 3,
  maximumFractionDigits: 3,
  signDisplay: "exceptZero",
});

export const formatPrice = (value: number | null | undefined) =>
  value == null ? "—" : euro.format(value);
export const formatGap = (value: number | null | undefined) =>
  value == null ? "—" : `${signed.format(value)} €`;
// Partagés avec les autres sections : définis dans lib/format.
export { formatAgo, formatCount } from "./format";

const shortDay = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short" });
const longDay = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "long",
  year: "numeric",
});
const monthYear = new Intl.DateTimeFormat("fr-FR", { month: "short", year: "2-digit" });

// Jour AAAA-MM-JJ lu à midi : pas de décalage de fuseau sur la date affichée.
const dayOf = (day: string) => new Date(`${day}T12:00:00`);
export const formatShortDay = (day: string) => shortDay.format(dayOf(day));
export const formatLongDay = (day: string) => longDay.format(dayOf(day));
export const formatMonth = (day: string) => monthYear.format(dayOf(day));
