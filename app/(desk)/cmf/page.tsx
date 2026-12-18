import { CmfSwatch } from "@/components/cmf-swatch";
import { EmptyPanel } from "@/components/empty-panel";
import { FilterPill, Metric, StatusChip } from "@/components/order-dashboard";
import { PageHeader } from "@/components/page-header";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { createSupabaseClient } from "@/lib/supabase/server";

export const metadata = { title: "CMF demand" };

type PlanRow = { model_color: string; units: number };
type DemandRow = {
  part_group: string;
  cmf_catalog_id: string | null;
  cmf_code: string | null;
  color: string;
  finish: string | null;
  hex_preview: string | null;
  production_units: number;
  custom_units: number;
  total_units: number;
  not_in_plan: boolean;
};

const count = new Intl.NumberFormat("en-US");
const numberClass = "text-right tabular-nums";
const firstPart = "Main Body Panels";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ part?: string }>;
}) {
  const params = await searchParams;
  const client = await createSupabaseClient();
  if (!client) return null;

  // The workbook importer reads the Batch 1 plan and associates its specs with Batch 1.
  const [plan, demand] = await Promise.all([
    client
      .from("production_plan")
      .select("model_color,units")
      .eq("batch", 1)
      .order("units", { ascending: false })
      .order("model_color")
      .returns<PlanRow[]>(),
    client
      .from("v_cmf_demand")
      .select(
        "part_group,cmf_catalog_id,cmf_code,color,finish,hex_preview,production_units,custom_units,total_units,not_in_plan",
      )
      .eq("batch", 1)
      .order("part_group")
      .order("production_units", { ascending: false })
      .order("color")
      .order("cmf_catalog_id")
      .returns<DemandRow[]>(),
  ]);

  const models = plan.data ?? [];
  const rows = demand.data ?? [];
  const groups = [...new Set(rows.map((row) => row.part_group))];
  const defaultPart =
    groups.find((group) => group.toLowerCase() === firstPart.toLowerCase()) ??
    groups[0];
  const selected = groups.find((group) => group === params.part) ?? defaultPart;
  const visible = rows.filter((row) => row.part_group === selected);
  const total = visible.reduce(
    (sum, row) => ({
      production: sum.production + Number(row.production_units),
      custom: sum.custom + Number(row.custom_units),
      units: sum.units + Number(row.total_units),
    }),
    { production: 0, custom: 0, units: 0 },
  );
  const productionPlan = models.reduce((sum, row) => sum + row.units, 0);

  return (
    <>
      <PageHeader eyebrow="Production · Batch 1" title="CMF demand" />
      {plan.error || demand.error ? (
        <EmptyPanel>
          CMF demand could not be loaded. Refresh the page to try again.
        </EmptyPanel>
      ) : models.length || rows.length ? (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Metric
              label="Production plan"
              value={count.format(productionPlan)}
              note="Units across all model colors"
            />
            <Metric
              label="Planned colors"
              value={count.format(models.length)}
            />
            <Metric label="Part groups" value={count.format(groups.length)} />
            <Metric
              label="Selected part demand"
              value={count.format(total.units)}
              note={selected}
            />
          </div>
          <section
            className="min-w-0 space-y-4 rounded-xl border bg-surface p-5"
            aria-labelledby="production-colors"
          >
            <h2 id="production-colors" className="text-lg font-medium">
              Production plan by model color
            </h2>
            {models.length ? (
              <ul className="grid gap-3">
                {models.map((model) => (
                  <li key={model.model_color} className="grid gap-1">
                    <div className="flex justify-between gap-3">
                      <span className="min-w-0 break-words">
                        {model.model_color}
                      </span>
                      <span className="tabular-nums">
                        {count.format(model.units)}
                      </span>
                    </div>
                    <div
                      aria-hidden="true"
                      className="h-1.5 overflow-hidden rounded-full bg-surface-2"
                    >
                      <div
                        className="h-full rounded-full bg-chart-navy"
                        style={{
                          width: `${models[0].units ? (model.units / models[0].units) * 100 : 0}%`,
                        }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyPanel>No production colors are visible.</EmptyPanel>
            )}
          </section>
          <section className="min-w-0 space-y-4" aria-labelledby="part-demand">
            <h2 id="part-demand" className="text-lg font-medium">
              Demand by part
            </h2>
            {groups.length ? (
              <>
                <nav aria-label="Part groups" className="flex flex-wrap gap-2">
                  {groups.map((group) => (
                    <FilterPill
                      key={group}
                      href={`/cmf?${new URLSearchParams({ part: group })}#part-demand`}
                      active={group === selected}
                    >
                      {group}
                    </FilterPill>
                  ))}
                </nav>
                <div className="min-w-0 rounded-xl border bg-surface">
                  <Table aria-label={`${selected} demand`}>
                    <TableHeader>
                      <TableRow>
                        <TableHead scope="col">Color and finish</TableHead>
                        <TableHead scope="col">CMF code</TableHead>
                        <TableHead scope="col" className={numberClass}>
                          Production
                        </TableHead>
                        <TableHead scope="col" className={numberClass}>
                          Custom
                        </TableHead>
                        <TableHead scope="col" className={numberClass}>
                          Total pcs
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {visible.map((row) => (
                        <TableRow key={row.cmf_catalog_id ?? row.color}>
                          <TableCell>
                            <span className="flex flex-wrap items-center gap-2">
                              <CmfSwatch hex={row.hex_preview} />
                              {row.color}
                              {row.finish ? ` · ${row.finish}` : ""}
                              {row.not_in_plan && (
                                <StatusChip tone="warning">
                                  Not in plan
                                </StatusChip>
                              )}
                            </span>
                          </TableCell>
                          <TableCell>{row.cmf_code ?? "—"}</TableCell>
                          <TableCell className={numberClass}>
                            {count.format(row.production_units)}
                          </TableCell>
                          <TableCell className={numberClass}>
                            {count.format(row.custom_units)}
                          </TableCell>
                          <TableCell className={numberClass}>
                            {count.format(row.total_units)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                    <TableFooter>
                      <TableRow>
                        <TableHead scope="row" colSpan={2}>
                          Total
                        </TableHead>
                        <TableCell className={numberClass}>
                          {count.format(total.production)}
                        </TableCell>
                        <TableCell className={numberClass}>
                          {count.format(total.custom)}
                        </TableCell>
                        <TableCell className={numberClass}>
                          {count.format(total.units)}
                        </TableCell>
                      </TableRow>
                    </TableFooter>
                  </Table>
                </div>
                <p className="text-sm text-text-3">
                  Custom demand counts only the parts specified in each order’s
                  latest spec. Orders waiting for a spec are excluded.
                </p>
              </>
            ) : (
              <EmptyPanel>No mapped part demand is visible.</EmptyPanel>
            )}
          </section>
        </>
      ) : (
        <EmptyPanel>
          No production plan or CMF demand is visible yet.
        </EmptyPanel>
      )}
    </>
  );
}
