/** Formato español para cifras y fechas: la API devuelve números, la web los escribe. */
const nf = new Map<number, Intl.NumberFormat>();
const numero = (n: number, d = 0) => {
  if (!nf.has(d)) nf.set(d, new Intl.NumberFormat("es-ES", { minimumFractionDigits: d, maximumFractionDigits: d }));
  return nf.get(d)!.format(n);
};
export const fmt = {
  num: numero,
  eur: (n: number) => `${numero(n, 2)} €`,
  /** Con punto de miles también en cifras de 4 dígitos («2.562»), para las cifras grandes. */
  miles: (n: number, d = 0) => n.toLocaleString("es-ES", { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: "always" } as unknown as Intl.NumberFormatOptions),
  fechaLarga: (iso: string) => new Intl.DateTimeFormat("es-ES", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${iso}T12:00:00Z`)),
};
