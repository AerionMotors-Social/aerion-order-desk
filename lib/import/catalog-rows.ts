import {
  accentType,
  cmfAlias,
  cmfVariant,
  customType,
  hexPreview,
  InvalidRow,
  key,
  positiveInteger,
  required,
  text,
  webUrl,
  type Cell,
} from "./normalizers";
import { customParts, field, type SheetRow } from "./rows";
import type { Values } from "./sheets";

const modelColors = [
  "Blue",
  "Silver",
  "Sienna",
  "Green",
  "Vermillion",
  "Purple",
] as const;

export function parseProduction(values: Values) {
  const headerIndex = values.findIndex((row) =>
    modelColors.every((model) => row.some((cell) => key(cell) === key(model))),
  );
  const batchIndex = values.findIndex(
    (row, index) =>
      index > headerIndex && row.some((cell) => key(cell) === "batch 1"),
  );
  if (headerIndex < 0 || batchIndex < 0)
    throw new InvalidRow(
      "Production Order is missing the batch header or Batch 1 row",
    );
  const plan = modelColors.map((modelColor) => {
    const column = values[headerIndex].findIndex(
      (cell) => key(cell) === key(modelColor),
    );
    return {
      batch: 1,
      modelColor,
      units: positiveInteger(values[batchIndex][column], `${modelColor} units`),
    };
  });
  const amountFor = (label: string) => {
    const row = values.find((cells) =>
      cells.some((cell) => key(cell) === key(label)),
    );
    if (!row) throw new InvalidRow(`Missing production total: ${label}`);
    return positiveInteger(
      row[row.findIndex((cell) => key(cell) === key(label)) + 1],
      label,
    );
  };
  if (
    plan.reduce((total, row) => total + row.units, 0) + amountFor("Custom") !==
    amountFor("Batch Size")
  ) {
    throw new InvalidRow(
      "Production colors plus custom units do not equal the batch size",
    );
  }
  return { plan, number: batchIndex + 1 };
}

export function parseManagement(row: SheetRow) {
  const cell = (name: string) => field(row, name);
  const type = key(cell("Order type"));
  const priority = { common: 1, split: 2, detail: 3 }[type];
  if (!priority) return null;
  const partGroup = required(
    cell("Part / CMF group"),
    "Part / CMF group",
  ).replace(/[“”]/g, '"');
  const bom = text(cell("BOM Part Numbers")) ?? text(cell("BOM"));
  const part = {
    partGroup,
    side: text(cell("Side")),
    bomPartNumbers:
      bom
        ?.split(/[,;\n]+/)
        .map((number) => number.trim())
        .filter(Boolean) ?? [],
    digitalId: text(cell("Digital ID")),
  };
  const color = cell("Color / Finish");
  const code = text(cell("CMF code"))
    ?.toUpperCase()
    .replace(/\s*\/\s*/g, " / ");
  if (!text(color) && !code)
    return { part, variant: null, models: [], priority };
  if (!code) throw new InvalidRow("Missing CMF code");
  const variant = cmfVariant(color);
  const modelList = key(cell("Models"));
  const models =
    modelList === "all"
      ? [...modelColors]
      : modelColors.filter((model) =>
          modelList.split(/\s*[,/]\s*/).includes(key(model)),
        );
  if (
    modelList &&
    modelList !== "all" &&
    modelList
      .split(/\s*[,/]\s*/)
      .some((model) => !modelColors.some((name) => key(name) === model))
  ) {
    throw new InvalidRow("Unrecognized production model in Order Management");
  }
  return {
    part,
    models,
    priority,
    variant: {
      code,
      color: variant.color,
      finish: variant.finish,
      material: variant.material,
      hexPreview:
        hexPreview(cell("Color sample")) ?? hexPreview(cell("Hex Preview")),
      aliases: [
        ...new Set([
          variant.raw,
          cmfAlias(variant.raw),
          `${variant.color} - ${variant.finish}`,
        ]),
      ],
    },
  };
}

export function parseCustom(row: SheetRow, renderFormula: Cell) {
  const cell = (name: string) => field(row, name);
  const match = key(cell("Match status"));
  const parts = customParts.map((partGroup) => {
    const value = text(cell(partGroup));
    return {
      partGroup,
      colorRaw: value && !/^[-–—]+$/.test(value) ? value : null,
    };
  });
  const populated = parts.filter((part) => part.colorRaw);
  // Waiting rows in the source template prefill only the Fins Panel Decoration.
  if (
    populated.length === 1 &&
    populated[0].partGroup === "Fins Panel Decoration" &&
    cmfAlias(populated[0].colorRaw) === "silver-matte" &&
    ["model unconfirmed", "no en panel spec"].includes(match)
  ) {
    populated[0].colorRaw = null;
  }
  return {
    po: positiveInteger(cell("PO No"), "PO No"),
    customerName: text(cell("Customer Name")),
    type: customType(cell("Custom or Production")),
    accentType: accentType(cell("Accent Custom or Production")),
    baseModel: text(cell("Production model")),
    renderUrl: webUrl(renderFormula) ?? webUrl(cell("Image Visualization")),
    modelUnconfirmed: match === "model unconfirmed",
    parts,
  };
}
