import { describe, expect, it } from "vitest";
import {
  parseCustom,
  parseManagement,
  parseProduction,
} from "../../lib/import/catalog-rows";
import { isCronAuthorized } from "../../lib/import/cron-auth";
import {
  accentType,
  cmfAlias,
  cmfVariant,
  colorStatus,
  customType,
  edition,
  hexPreview,
  key,
  orderDate,
  paidInMillions,
  paymentStatus,
  phone,
  positiveInteger,
  required,
  rupiah,
  sourceGroup,
  testRide,
  text,
  timestamp,
  webUrl,
} from "../../lib/import/normalizers";
import { customParts, field, rows, tabs } from "../../lib/import/rows";

describe("Google Sheets cell normalization", () => {
  it("trims display values and normalizes case, curly quotes and embedded newlines for matching", () => {
    expect(text("  SAMPLE  ")).toBe("SAMPLE");
    expect(text(" ")).toBeNull();
    expect(text(false)).toBe("false");
    expect(key("  BADGE “Luna”\nSide   Rear ")).toBe('badge "luna" side rear');
    expect(() => required(null, "Label")).toThrow("Missing Label");
  });

  it.each([
    ["0812-555-0101", "+628125550101"],
    ["+62 812 555 0101", "+628125550101"],
    [8125550101, "+628125550101"],
    ["021 555 0101", "+62215550101"],
    ["", null],
  ])("normalizes Indonesian phone %s", (input, expected) => {
    expect(phone(input)).toBe(expected);
    expect(() => phone("+1 202 555 0100")).toThrow("Invalid Indonesian phone");
  });

  it.each([
    ["FE021", "founders_edition"],
    ["LSE005", "luna_signature"],
    ["JL531", "just_luna"],
    ["JLE591", "just_luna"],
  ])("derives edition from %s", (code, expected) =>
    expect(edition(code)).toBe(expected),
  );

  it("rejects unrecognized order codes and invalid integers", () => {
    expect(() => edition("XX1")).toThrow("Unrecognized serial prefix");
    expect(positiveInteger("50 ", "PO No")).toBe(50);
    expect(() => positiveInteger("3.5", "PO No")).toThrow("Invalid PO No");
  });

  it("stores exact whole rupiah from grouped prices and decimal millions", () => {
    expect(rupiah("Rp 3.500.000")).toBe(3500000n);
    expect(rupiah("3,500,000")).toBe(3500000n);
    expect(rupiah(3500000)).toBe(3500000n);
    expect(rupiah("")).toBeNull();
    expect(() => rupiah("32 MIO")).toThrow("Invalid whole-rupiah price");
    expect(paidInMillions(3.5)).toBe(3500000n);
    expect(paidInMillions("3,125001")).toBe(3125001n);
    expect(paidInMillions("—")).toBe(0n);
    expect(() => paidInMillions("-3")).toThrow("Invalid Paid amount");
    expect(() => paidInMillions("0.0000001")).toThrow("Invalid Paid amount");
  });

  it("normalizes payment, test ride, and color selections", () => {
    expect(paymentStatus(" PAID ", "PRICE 32 MIO")).toBe("deposit_paid");
    expect(paymentStatus("Not Yet Paid off", "")).toBe("balance_due");
    expect(paymentStatus("", "")).toBe("unknown");
    expect(paymentStatus("PAID", "REFUND requested")).toBe("refunded");
    expect(() => paymentStatus("Unexpected", "")).toThrow(
      "Unrecognized payment status",
    );
    expect(testRide("Yes, Test Ride")).toBe("yes");
    expect(testRide("No, Without Test Ride")).toBe("no");
    expect(testRide("No, Outside Jakarta")).toBe("outside_jakarta");
    expect(testRide("")).toBeNull();
    expect(() => testRide("Other")).toThrow("Unrecognized Test Ride");
    expect(["TBC", "TBA", ""].map(colorStatus)).toEqual([
      "not_chosen",
      "not_chosen",
      "not_chosen",
    ]);
    expect(colorStatus("Sample Blue")).toBe("chosen");
  });

  it.each([
    ["Meta Ads", "social_ads"],
    ["Aerion website", "website"],
    ["Friend referral", "referral"],
    ["Partner", "partner"],
    ["Walk-in", "walk_in"],
    ["Sales DB", "sales_db"],
    ["Manual note", "other"],
  ])("maps %s into a source group", (input, expected) =>
    expect(sourceGroup(input)).toBe(expected),
  );

  it("supports Sheets serial dates and Jakarta wall clock alongside zoned timestamps", () => {
    expect(orderDate(46229)).toBe("2026-07-26");
    expect(orderDate("26/07/2026")).toBe("2026-07-26");
    expect(orderDate("2026-07-26")).toBe("2026-07-26");
    expect(timestamp(46229.5).toISOString()).toBe("2026-07-26T05:00:00.000Z");
    expect(timestamp("26 Jul 2026 12:01").toISOString()).toBe(
      "2026-07-26T05:01:00.000Z",
    );
    expect(timestamp("26/07/2026 12:01:02").toISOString()).toBe(
      "2026-07-26T05:01:02.000Z",
    );
    expect(timestamp("2026-07-26T12:01:02+07:00").toISOString()).toBe(
      "2026-07-26T05:01:02.000Z",
    );
    expect(() => orderDate("2026-02-30")).toThrow("Invalid order date");
    expect(() => timestamp("2026-07-26 25:00")).toThrow("Invalid timestamp");
  });

  it("retains safe links from hyperlinks and image formulas", () => {
    expect(webUrl("https://example.test/proof")).toBe(
      "https://example.test/proof",
    );
    expect(webUrl('=HYPERLINK("https://example.test/proof"; "Receipt")')).toBe(
      "https://example.test/proof",
    );
    expect(webUrl('=IMAGE("https://example.test/render")')).toBe(
      "https://example.test/render",
    );
    expect(webUrl("javascript:alert(1)")).toBeNull();
    expect(webUrl("View image")).toBeNull();
  });

  it("maps custom types and CMF aliases without guessing a swatch", () => {
    expect(customType("Custom color")).toBe("custom");
    expect(customType("Prod color")).toBe("production");
    expect(customType("Prod Color Edit")).toBe("production_edit");
    expect(accentType("Prod Color Edit")).toBe("production");
    expect(accentType("")).toBeNull();
    expect(() => customType("Unknown")).toThrow("Unrecognized custom");
    expect(
      ["Silver-哑光磨砂", "Silver - Matte", "Silver-\nMatte"].map(cmfAlias),
    ).toEqual(["silver-matte", "silver-matte", "silver-matte"]);
    expect(cmfVariant("Black - Matte - Grain")).toMatchObject({
      color: "Black",
      finish: "matte",
      material: "Grain",
    });
    expect(cmfVariant("Silver-哑光磨砂")).toMatchObject({
      color: "Silver",
      finish: "matte",
    });
    expect(hexPreview("#a1b2c3")).toBe("#A1B2C3");
    expect(hexPreview("Blue")).toBeNull();
  });
});

describe("sheet ranges", () => {
  it("keeps source row numbers and validates headers", () => {
    const parsed = rows(
      [["PO No", "Custom or\nProduction"], [], [7, "Prod color"]],
      tabs.custom,
      ["PO No", "Custom or Production"],
    );
    expect(parsed.map((row) => row.number)).toEqual([4]);
    expect(field(parsed[0], "Custom or Production")).toBe("Prod color");
    expect(() => rows([["Unrelated"]], tabs.custom, ["PO No"])).toThrow(
      "Missing columns: PO No",
    );
  });

  it("recognizes the single default fin-decoration placeholder as waiting", () => {
    const headers = ["PO No", "Match status", ...customParts];
    const waiting = [
      7,
      "Model unconfirmed",
      null,
      null,
      null,
      "Silver -\nMatte",
    ];
    const [row] = rows([headers, waiting], tabs.custom, headers);
    expect(
      parseCustom(row, null).parts.every((part) => part.colorRaw == null),
    ).toBe(true);
    waiting[2] = "Navy Blue - Matte";
    const [filled] = rows([headers, waiting], tabs.custom, headers);
    expect(
      parseCustom(filled, null).parts.filter((part) => part.colorRaw),
    ).toHaveLength(2);
  });

  it("maps production models and rejects a batch whose totals do not reconcile", () => {
    const input = [
      ["Batch Size", 500],
      ["Custom", 50],
      ["Blue", "Silver", "Sienna", "Green", "Vermillion", "Purple"],
      ["Batch 1", null, null, 60, 60, 125, 125, 40, 40],
    ];
    input[2] = [null, null, null, ...input[2]];
    expect(parseProduction(input).plan.map((model) => model.units)).toEqual([
      60, 60, 125, 125, 40, 40,
    ]);
    input[0][1] = 501;
    expect(() => parseProduction(input)).toThrow("do not equal");

    const [row] = rows(
      [
        [
          "Order type",
          "Part / CMF group",
          "Side",
          "Color / Finish",
          "CMF code",
          "Models",
        ],
        [
          "DETAIL",
          "Fins Panel",
          "Front",
          "Silver - 哑光磨砂",
          "COL-001/FIN-001",
          "Blue / Silver",
        ],
      ],
      tabs.management,
      ["Order type"],
    );
    expect(parseManagement(row)).toMatchObject({
      priority: 3,
      models: ["Blue", "Silver"],
      variant: { code: "COL-001 / FIN-001", finish: "matte" },
    });
  });
});

describe("cron bearer authentication", () => {
  it("rejects absent configuration, other authentication schemes and mismatched tokens", () => {
    expect(isCronAuthorized("Bearer test-key", "test-key")).toBe(true);
    expect(isCronAuthorized("Bearer TEST-key", "test-key")).toBe(false);
    expect(isCronAuthorized("Basic test-key", "test-key")).toBe(false);
    expect(isCronAuthorized("Bearer test-key", undefined)).toBe(false);
    expect(isCronAuthorized(null, "test-key")).toBe(false);
    expect(isCronAuthorized("Bearer shorter", "test-key")).toBe(false);
  });
});
