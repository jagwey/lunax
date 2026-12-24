/**
 * Colours for wires and plotted series, in a fixed order that stays apart for colour-blind readers.
 * Red is left out: on this page it means power or a failure.
 */
const SLOTS = [
  "light-dark(#257de0, #338ced)",
  "light-dark(#f47230, #e76624)",
  "light-dark(#00b894, #00a888)",
  "light-dark(#f2a600, #d28e05)",
  "light-dark(#ee7fac, #e24d8b)",
  "light-dark(#008a17, #0aac23)",
  "light-dark(#6a4ce2, #9887ef)",
] as const;

/** Past the last colour a line goes grey instead of borrowing another line's colour. */
export const seriesColor = (index: number): string => SLOTS[index] ?? "var(--muted-foreground)";
