import type { cmfCatalog, customSpecs, orders } from "../../db/schema";

type OrderFields = typeof orders.$inferSelect;

export type Cell = string | number | boolean | null | undefined;

export class InvalidRow extends Error {}

export function text(cell: Cell) {
  const value = cell == null ? "" : String(cell).trim();
  return value || null;
}

export function key(cell: Cell) {
  return (text(cell) ?? "")
    .normalize("NFKC")
    .replace(/[“”‘’]/g, (quote) => (quote === "“" || quote === "”" ? '"' : "'"))
    .replace(/\s+/g, " ")
    .toLowerCase();
}

export function required(cell: Cell, field: string) {
  const value = text(cell);
  if (!value) throw new InvalidRow(`Missing ${field}`);
  return value;
}

export function phone(cell: Cell) {
  if (cell == null || !text(cell)) return null;
  const digits = String(cell).replace(/\D/g, "");
  const national = digits.startsWith("0")
    ? digits.slice(1)
    : digits.startsWith("62")
      ? digits.slice(2)
      : digits.startsWith("8")
        ? digits
        : "";
  if (!/^[1-9]\d{6,12}$/.test(national))
    throw new InvalidRow("Invalid Indonesian phone");
  return `+62${national}`;
}

export function edition(serial: string): OrderFields["edition"] {
  if (/^FE/i.test(serial)) return "founders_edition";
  if (/^LSE/i.test(serial)) return "luna_signature";
  if (/^JL/i.test(serial)) return "just_luna";
  throw new InvalidRow("Unrecognized serial prefix");
}

export function rupiah(cell: Cell) {
  const value = text(cell)
    ?.replace(/^rp\s*/i, "")
    .replace(/\s/g, "");
  if (!value) return null;
  if (!/^(\d+|\d{1,3}(,\d{3})+|\d{1,3}(\.\d{3})+)$/.test(value)) {
    throw new InvalidRow("Invalid whole-rupiah price");
  }
  const amount = BigInt(value.replace(/[,.]/g, ""));
  if (amount > 9223372036854775807n)
    throw new InvalidRow("Price exceeds database range");
  return amount;
}

export function paidInMillions(cell: Cell) {
  const value = text(cell);
  if (!value || /^[-–—]$/.test(value)) return 0n;
  const match = /^(\d+)(?:[.,](\d{1,6}))?$/.exec(value);
  if (!match) throw new InvalidRow("Invalid Paid amount in millions");
  const amount =
    BigInt(match[1]) * 1000000n + BigInt((match[2] ?? "").padEnd(6, "0"));
  if (amount > 9223372036854775807n)
    throw new InvalidRow("Paid amount exceeds database range");
  return amount;
}

export function paymentStatus(
  status: Cell,
  note: Cell,
): OrderFields["paymentStatus"] {
  if (/refund/i.test(text(note) ?? "")) return "refunded";
  switch (key(status)) {
    case "paid":
      return "deposit_paid";
    case "not yet paid off":
      return "balance_due";
    case "":
      return "unknown";
    default:
      throw new InvalidRow("Unrecognized payment status");
  }
}

export function testRide(cell: Cell): OrderFields["testRide"] {
  switch (key(cell)) {
    case "yes, test ride":
      return "yes";
    case "no, without test ride":
      return "no";
    case "no, outside jakarta":
      return "outside_jakarta";
    case "":
      return null;
    default:
      throw new InvalidRow("Unrecognized Test Ride value");
  }
}

export function colorStatus(cell: Cell): OrderFields["colorStatus"] {
  return ["", "tbc", "tba"].includes(key(cell)) ? "not_chosen" : "chosen";
}

export function sourceGroup(
  cell: Cell,
): NonNullable<OrderFields["sourceGroup"]> {
  const source = key(cell);
  if (
    /\b(ad[s]?|advertising|campaign)\b/.test(source) ||
    /^(ig|instagram|facebook|meta|tiktok)$/.test(source)
  )
    return "social_ads";
  if (/\b(web(site)?|landing page)\b/.test(source)) return "website";
  if (/\b(referral|referred|friend|family)\b/.test(source)) return "referral";
  if (/\b(partner|partnership)\b/.test(source)) return "partner";
  if (/\bwalk[ -]?in\b|\bshowroom\b/.test(source)) return "walk_in";
  if (/\bsales\s*(db|database)\b/.test(source)) return "sales_db";
  return "other";
}

const months = [
  "jan",
  "feb",
  "mar",
  "apr",
  "may",
  "jun",
  "jul",
  "aug",
  "sep",
  "oct",
  "nov",
  "dec",
];

function sheetWallTime(cell: Cell, label: string): Date {
  if (
    typeof cell === "number" &&
    Number.isFinite(cell) &&
    cell > 0 &&
    cell < 1000000
  ) {
    return new Date(Date.UTC(1899, 11, 30) + Math.round(cell * 86400000));
  }
  const value = required(cell, label);
  const [dateValue, timeValue = "00:00:00"] = value.split(/\s+(?=\d{1,2}:)|T/);
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(dateValue);
  const local = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(dateValue);
  const named = /^(\d{1,2})\s+([a-z]{3,9})\s+(\d{4})$/i.exec(dateValue);
  const clock = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(timeValue);
  const [year, month, day] = iso
    ? [Number(iso[1]), Number(iso[2]), Number(iso[3])]
    : local
      ? [Number(local[3]), Number(local[2]), Number(local[1])]
      : named
        ? [
            Number(named[3]),
            months.indexOf(named[2].slice(0, 3).toLowerCase()) + 1,
            Number(named[1]),
          ]
        : [0, 0, 0];
  if (
    !clock ||
    year < 1900 ||
    Number(clock[1]) > 23 ||
    Number(clock[2]) > 59 ||
    Number(clock[3] ?? 0) > 59
  ) {
    throw new InvalidRow(`Invalid ${label}`);
  }
  const result = new Date(
    Date.UTC(
      year,
      month - 1,
      day,
      Number(clock[1]),
      Number(clock[2]),
      Number(clock[3] ?? 0),
    ),
  );
  if (
    result.getUTCFullYear() !== year ||
    result.getUTCMonth() !== month - 1 ||
    result.getUTCDate() !== day
  ) {
    throw new InvalidRow(`Invalid ${label}`);
  }
  return result;
}

export function orderDate(cell: Cell) {
  return sheetWallTime(cell, "order date").toISOString().slice(0, 10);
}

export function timestamp(cell: Cell) {
  const value = text(cell);
  if (
    typeof cell === "string" &&
    value &&
    /^\d{4}-\d{2}-\d{2}T.*(?:z|[+-]\d{2}:\d{2})$/i.test(value)
  ) {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.valueOf())) return parsed;
    throw new InvalidRow("Invalid timestamp");
  }
  // The spreadsheets use Jakarta wall time (UTC+07:00).
  return new Date(
    sheetWallTime(cell, "timestamp").valueOf() - 7 * 60 * 60 * 1000,
  );
}

export function webUrl(cell: Cell) {
  const value = text(cell);
  if (!value) return null;
  const match = /^=(?:HYPERLINK|IMAGE)\(\s*"([^"]+)"/i.exec(value);
  try {
    const url = new URL(match?.[1] ?? value);
    if (url.protocol === "https:" || url.protocol === "http:")
      return url.toString();
  } catch {
    // A display label or an embedded image has no URL we can safely import.
  }
  return null;
}

export function positiveInteger(cell: Cell, label: string) {
  const value = text(cell);
  if (
    !value ||
    !/^\d+$/.test(value) ||
    Number(value) > 2147483647 ||
    Number(value) < 1
  ) {
    throw new InvalidRow(`Invalid ${label}`);
  }
  return Number(value);
}

export function customType(cell: Cell): OrderFields["customType"] {
  switch (key(cell)) {
    case "custom color":
    case "custom":
      return "custom";
    case "prod color":
    case "production":
    case "production color":
      return "production";
    case "prod color edit":
    case "production edit":
    case "production color edit":
      return "production_edit";
    case "":
      return null;
    default:
      throw new InvalidRow("Unrecognized custom or production selection");
  }
}

export function accentType(
  cell: Cell,
): (typeof customSpecs.$inferSelect)["accentType"] {
  const value = customType(cell);
  return value === "production_edit" ? "production" : value;
}

export function cmfAlias(cell: Cell) {
  return key(cell)
    .replaceAll("哑光磨砂", "matte")
    .replace(/[—–]/g, "-")
    .replace(/\s*-\s*/g, "-")
    .replace(/\s*\/\s*/g, "/")
    .trim();
}

export function cmfVariant(cell: Cell) {
  const raw = required(cell, "Color / Finish");
  const [color, ...details] = raw.split(
    /\s+[-–—]\s+|(?<=\p{L})-(?=matte\b|gloss\b|satin\b|哑光磨砂)/iu,
  );
  const description = key(details.join(" ")).replaceAll("哑光磨砂", "matte");
  const finish: (typeof cmfCatalog.$inferSelect)["finish"] =
    (["matte", "gloss", "satin", "leather", "thread"] as const).find(
      (candidate) => new RegExp(`\\b${candidate}\\b`).test(description),
    ) ?? "other";
  return {
    color: color.trim(),
    finish,
    material: details.slice(finish === "other" ? 0 : 1).join(" - ") || null,
    raw,
  };
}

export function hexPreview(cell: Cell) {
  const value = text(cell);
  return value && /^#[0-9a-f]{6}$/i.test(value) ? value.toUpperCase() : null;
}
