import Image from "next/image";
import Link from "next/link";
import { CmfSwatch } from "@/components/cmf-swatch";
import { EmptyPanel } from "@/components/empty-panel";
import { FilterPill, StatusChip } from "@/components/order-dashboard";
import { PageHeader } from "@/components/page-header";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { customParts } from "@/lib/import/rows";
import { filterKey } from "@/lib/order-dashboard";
import { createSupabaseClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";

export const metadata = { title: "Custom order tracker" };

const types = {
  all: "All",
  custom: "Custom color",
  production: "Production",
  production_edit: "Production with edits",
};

const columns = {
  waiting: "Waiting for spec",
  spec_filled: "Spec filled",
  spec_approved: "Approved by customer",
  sent_to_factory: "Sent to factory",
};

const statuses = {
  draft: "Draft",
  sent: "Sent for approval",
  approved: "Approved",
  changes_requested: "Changes requested",
};

type BoardOrder = {
  order_id: string;
  serial: string | null;
  customer_name: string;
  pic_name: string | null;
  custom_type: Exclude<keyof typeof types, "all"> | null;
  model_unconfirmed: boolean;
  board_column: keyof typeof columns;
  spec_id: string | null;
  version: number | null;
  spec_status: keyof typeof statuses | null;
  base_model: string | null;
  accent_type: string | null;
  render_url: string | null;
  main_body_hex: string | null;
  fins_hex: string | null;
};

type SpecPart = {
  part_group: string;
  color_raw: string | null;
  cmf_code: string | null;
  catalog: { color: string; finish: string; hex_preview: string | null } | null;
};

function orderLink(type: keyof typeof types, order?: string) {
  const params = new URLSearchParams();
  if (type !== "all") params.set("type", type);
  if (order) params.set("order", order);
  const query = params.toString();
  return `/custom${query ? `?${query}` : ""}${order ? "#spec" : ""}`;
}

function renderLink(value: string | null) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; order?: string }>;
}) {
  const params = await searchParams;
  const type = filterKey(types, params.type) ?? "all";
  const client = await createSupabaseClient();
  if (!client) return null;

  const board = await client
    .from("v_custom_board")
    .select(
      "order_id,serial,customer_name,pic_name,custom_type,model_unconfirmed,board_column,spec_id,version,spec_status,base_model,accent_type,render_url,main_body_hex,fins_hex",
    )
    .order("order_date", { nullsFirst: false })
    .order("order_id")
    .returns<BoardOrder[]>();
  const orders = board.data ?? [];
  const visible =
    type === "all"
      ? orders
      : orders.filter((order) => order.custom_type === type);
  const selected = visible.find((order) => order.order_id === params.order);
  const [parts, render, syncedRender] = selected?.spec_id
    ? await Promise.all([
        client
          .from("custom_spec_parts")
          .select(
            "part_group,color_raw,cmf_code,catalog:cmf_catalog!custom_spec_parts_catalog_fk(color,finish,hex_preview)",
          )
          .eq("spec_id", selected.spec_id)
          .returns<SpecPart[]>(),
        client.storage
          .from("spec-renders")
          .createSignedUrl(`${selected.spec_id}.png`, 600),
        client
          .from("cmf_sheet_renders")
          .select("spec_id")
          .eq("spec_id", selected.spec_id)
          .maybeSingle(),
      ])
    : [null, null, null];

  return (
    <>
      <PageHeader eyebrow="Onboarding" title="Custom order tracker" />
      {board.error ? (
        <EmptyPanel>
          Custom orders could not be loaded. Refresh the page to try again.
        </EmptyPanel>
      ) : (
        <>
          <nav aria-label="Customization type" className="flex flex-wrap gap-2">
            {(Object.keys(types) as (keyof typeof types)[]).map((key) => (
              <FilterPill key={key} href={orderLink(key)} active={key === type}>
                {types[key]}
                <span className="ml-2 tabular-nums text-text-3">
                  {key === "all"
                    ? orders.length
                    : orders.filter((order) => order.custom_type === key)
                        .length}
                </span>
              </FilterPill>
            ))}
          </nav>
          <div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {(Object.keys(columns) as (keyof typeof columns)[]).map(
              (column) => {
                const entries = visible.filter(
                  (order) => order.board_column === column,
                );
                return (
                  <section
                    key={column}
                    className="min-w-0 space-y-3 rounded-xl border bg-column p-3"
                  >
                    <h2 className="flex items-baseline justify-between gap-2 font-medium">
                      {columns[column]}{" "}
                      <span className="text-text-3 tabular-nums">
                        {entries.length}
                      </span>
                    </h2>
                    {entries.length ? (
                      <ul className="space-y-2">
                        {entries.map((order) => (
                          <li key={order.order_id}>
                            <Link
                              href={orderLink(type, order.order_id)}
                              aria-current={
                                selected?.order_id === order.order_id
                                  ? "true"
                                  : undefined
                              }
                              className={cn(
                                "block rounded-lg border bg-surface p-3 hover:border-accent",
                                selected?.order_id === order.order_id &&
                                  "border-accent",
                              )}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <span className="min-w-0 break-words font-medium">
                                  {order.customer_name}
                                </span>
                                <span className="flex gap-1 pt-1">
                                  <CmfSwatch hex={order.main_body_hex} />
                                  <CmfSwatch hex={order.fins_hex} />
                                </span>
                              </div>
                              <p className="mt-1 text-xs break-words text-text-2">
                                {[
                                  order.serial,
                                  order.pic_name,
                                  order.custom_type && types[order.custom_type],
                                ]
                                  .filter(Boolean)
                                  .join(" · ") || "—"}
                              </p>
                              {order.model_unconfirmed && (
                                <p className="mt-1 text-xs text-warn-text">
                                  Model unconfirmed
                                </p>
                              )}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="rounded-lg border border-dashed border-border-dashed p-3 text-xs text-text-3">
                        No matching orders in this stage.
                      </p>
                    )}
                  </section>
                );
              },
            )}
          </div>
          <section
            id="spec"
            aria-label="Customization spec"
            className="min-w-0 scroll-mt-6"
          >
            {selected ? (
              <SpecDetails
                order={selected}
                parts={parts?.data ?? []}
                failed={Boolean(parts?.error)}
                imageUrl={
                  syncedRender?.data
                    ? `/api/spec-renders/${selected.spec_id}`
                    : render?.data?.signedUrl
                }
              />
            ) : (
              <EmptyPanel>
                {orders.length
                  ? "Select an order to view its spec."
                  : "No Founders Edition orders are visible yet."}
              </EmptyPanel>
            )}
          </section>
        </>
      )}
    </>
  );
}

function SpecDetails({
  order,
  parts,
  failed,
  imageUrl,
}: {
  order: BoardOrder;
  parts: SpecPart[];
  failed: boolean;
  imageUrl?: string;
}) {
  const byGroup = new Map(parts.map((part) => [part.part_group, part]));
  const groups = [...new Set<string>([...customParts, ...byGroup.keys()])];
  const linkedRender = renderLink(order.render_url);
  const hasUnmapped = parts.some((part) => part.color_raw && !part.catalog);
  return (
    <div className="space-y-4 rounded-xl border bg-surface p-5">
      <header className="space-y-1">
        <p className="eyebrow">
          {order.version && order.spec_status
            ? `Spec · Version ${order.version} · ${statuses[order.spec_status]}`
            : "Waiting for spec"}
        </p>
        <h2 className="break-words text-lg font-medium">
          {order.customer_name}
        </h2>
        <p className="break-words text-text-2">
          {[
            order.serial,
            order.custom_type && types[order.custom_type],
            order.accent_type && `${order.accent_type} accent`,
            order.base_model,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      </header>
      {imageUrl && (
        <figure className="max-w-xl rounded-lg border bg-column p-3">
          <Image
            unoptimized
            src={imageUrl}
            width={1200}
            height={900}
            alt="Scooter visualization for this custom spec"
            className="h-auto max-h-[440px] w-full object-contain"
          />
          <figcaption className="mt-2 text-xs text-text-3">
            Image Visualization
          </figcaption>
        </figure>
      )}
      {order.spec_id ? (
        failed ? (
          <EmptyPanel>Spec parts could not be loaded.</EmptyPanel>
        ) : (
          <>
            <Table aria-label="Spec parts">
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">Part</TableHead>
                  <TableHead scope="col">Color</TableHead>
                  <TableHead scope="col">Finish</TableHead>
                  <TableHead scope="col">CMF code</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {groups.map((group) => {
                  const part = byGroup.get(group);
                  return (
                    <TableRow key={group}>
                      <TableCell>{group}</TableCell>
                      <TableCell>
                        <span className="flex items-center gap-2">
                          <CmfSwatch hex={part?.catalog?.hex_preview} />
                          {part?.catalog?.color ?? part?.color_raw ?? "—"}
                        </span>
                      </TableCell>
                      <TableCell className="capitalize">
                        {part?.catalog?.finish ?? "—"}
                      </TableCell>
                      <TableCell>
                        {part?.cmf_code ??
                          (part?.color_raw ? (
                            <StatusChip tone="warning">
                              Not in catalog
                            </StatusChip>
                          ) : (
                            "—"
                          ))}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            {hasUnmapped && (
              <p className="text-warn-text">
                Some spec colors need a CMF catalog match.
              </p>
            )}
            {linkedRender ? (
              <a
                className="inline-flex min-h-10 items-center text-accent underline-offset-4 hover:underline"
                href={linkedRender}
                target="_blank"
                rel="noreferrer"
              >
                Open spec render<span className="sr-only"> in a new tab</span>
              </a>
            ) : !imageUrl ? (
              <p className="text-text-3">No spec render linked.</p>
            ) : null}
          </>
        )
      ) : (
        <p className="text-text-2">
          This order is waiting for a spec from the CMF workbook.
        </p>
      )}
    </div>
  );
}
