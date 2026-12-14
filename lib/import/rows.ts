import { InvalidRow, key, text, type Cell } from "./normalizers";
import type { Values } from "./sheets";

export type SheetRow = {
  sheet: string;
  tab: string;
  number: number;
  cells: Record<string, Cell>;
};

export const tabs = {
  orders: { sheet: "Pre-Order Website", tab: "Data", header: 1 },
  founders: { sheet: "Pre-Order Website", tab: "Founders Edition", header: 1 },
  receipts: { sheet: "Pre-Order Website", tab: "Receipt Log", header: 1 },
  welcomes: { sheet: "Pre-Order Website", tab: "Welcome Email Log", header: 1 },
  management: { sheet: "CMF Submission", tab: "Order Management", header: 5 },
  production: { sheet: "CMF Submission", tab: "Production Order", header: 5 },
  custom: { sheet: "CMF Submission", tab: "Custom Order", header: 2 },
} as const;

export const customParts = [
  "Main Body Panels",
  "Front Mudguard",
  "Fins Panel",
  "Fins Panel Decoration",
  "Headlight Trim",
  "Apron Decoration Trim",
  "Seat Surface",
  "Seat Stitching",
  "Rims",
  "Grab Handle",
  'Badge "Luna" Side Rear',
] as const;

export function rows(
  values: Values,
  source: (typeof tabs)[keyof typeof tabs],
  requiredHeaders: readonly string[],
) {
  const [header = [], ...records] = values;
  const headers = header.map(key);
  const missing = requiredHeaders.filter(
    (name) => !headers.includes(key(name)),
  );
  if (missing.length)
    throw new InvalidRow(`Missing columns: ${missing.join(", ")}`);
  return records.flatMap((cells, index): SheetRow[] => {
    if (!cells.some((cell) => text(cell))) return [];
    return [
      {
        sheet: source.sheet,
        tab: source.tab,
        number: source.header + index + 1,
        cells: Object.fromEntries(
          headers.flatMap((name, column) =>
            name ? [[name, cells[column] ?? null]] : [],
          ),
        ),
      },
    ];
  });
}

export function field(row: SheetRow, name: string) {
  return row.cells[key(name)];
}
