import { useEffect, useState } from "react";
import {
  Tabs,
  TabList,
  Tab,
  TabPanels,
  TabPanel,
  DataTableSkeleton,
  Tag,
  InlineNotification,
  Button,
} from "@carbon/react";
import { ChartLine, Renew } from "@carbon/icons-react";
import { frappe } from "@/lib/frappe";

const API = "shree_polymer_console.shree_polymer_console.trace_analysis.";

type Row = Record<string, any>;

interface PanelDef {
  key: string;
  label: string;
  method: string;
  columns: { key: string; header: string }[];
  empty: string;
  tagFor?: (r: Row) => { key: string; type: any } | null;
}

const PANELS: PanelDef[] = [
  {
    key: "stuck", label: "Stuck Lots", method: "find_stuck_lots",
    columns: [
      { key: "identity", header: "Identity" }, { key: "item", header: "Item" },
      { key: "last_step", header: "Last Step" }, { key: "age_hours", header: "Age (h)" },
      { key: "threshold_hours", header: "Threshold (h)" }, { key: "since", header: "Since" },
    ],
    empty: "No stuck lots — everything is advancing within threshold.",
  },
  {
    key: "divergence", label: "Ops ⇄ Legacy Divergence", method: "find_divergence",
    columns: [
      { key: "reference_id", header: "Reference" }, { key: "process_code", header: "Process" },
      { key: "output_identity", header: "Identity" }, { key: "legacy_status", header: "Legacy" },
      { key: "posting_datetime", header: "When" },
    ],
    empty: "No divergence — Ops and Legacy legs are in sync.",
    tagFor: (r) => ({ key: r.legacy_status, type: r.legacy_status === "Failed" ? "red" : "gray" }),
  },
  {
    key: "anomalies", label: "Qty Anomalies", method: "qty_anomalies",
    columns: [
      { key: "process_code", header: "Process" }, { key: "item", header: "Item" },
      { key: "output_identity", header: "Output" }, { key: "qty_in", header: "In" },
      { key: "qty_out", header: "Out" }, { key: "gain_pct", header: "Gain %" },
    ],
    empty: "No impossible-gain anomalies (same-item out > in).",
  },
  {
    key: "hotspots", label: "Rejection Hot-spots", method: "rejection_hotspots",
    columns: [
      { key: "bucket", header: "Process" }, { key: "defect_type", header: "Defect" },
      { key: "rejected_nos", header: "Rejected (Nos)" }, { key: "rejected_kg", header: "Rejected (Kg)" },
      { key: "occurrences", header: "Occurrences" },
    ],
    empty: "No rejections recorded yet.",
  },
  {
    key: "yield", label: "Stage Yield (FPY)", method: "stage_yield",
    columns: [
      { key: "process_code", header: "Process" }, { key: "inspected", header: "Inspected" },
      { key: "rejected", header: "Rejected" }, { key: "fpy_pct", header: "First-Pass Yield %" },
    ],
    empty: "No yield signal yet (needs inspection/rejection data).",
    tagFor: (r) => ({ key: `${r.fpy_pct}%`, type: r.fpy_pct >= 95 ? "green" : r.fpy_pct >= 90 ? "teal" : "red" }),
  },
  {
    key: "cycle", label: "Cycle Times", method: "cycle_times",
    columns: [
      { key: "transition", header: "Transition" }, { key: "avg_hours", header: "Avg Hours" },
      { key: "samples", header: "Samples" },
    ],
    empty: "No completed step-to-step transitions yet.",
  },
];

function Panel({ def, active }: { def: PanelDef; active: boolean }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await frappe.call(API + def.method, {});
      setRows((res.message as Row[]) || []);
    } catch (e: any) {
      setError(e?.message || "Load failed");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (active && rows === null) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  if (loading || rows === null) return <DataTableSkeleton columnCount={def.columns.length} rowCount={4} />;
  if (error) return <InlineNotification kind="error" title="Error" subtitle={error} lowContrast />;

  return (
    <div className="spp-analysis-panel">
      <div className="spp-analysis-panel__bar">
        <Tag type={rows.length ? "high-contrast" : "green"}>{rows.length} rows</Tag>
        <Button size="sm" kind="ghost" renderIcon={Renew} onClick={load}>Refresh</Button>
      </div>
      {rows.length === 0 ? (
        <InlineNotification kind="success" title="All clear" subtitle={def.empty} lowContrast hideCloseButton />
      ) : (
        <div className="spp-analysis-table-wrap">
          <table className="spp-analysis-table">
            <thead>
              <tr>{def.columns.map((c) => <th key={c.key}>{c.header}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  {def.columns.map((c) => {
                    const tag = def.tagFor?.(r);
                    const isTagCol = tag && (c.key === "legacy_status" || c.key === "fpy_pct");
                    return (
                      <td key={c.key}>
                        {isTagCol ? <Tag type={tag!.type} size="sm">{tag!.key}</Tag>
                          : (r[c.key] ?? "—").toString()}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function ProductionAnalysisPage() {
  const [idx, setIdx] = useState(0);
  return (
    <div className="spp-process-screen">
      <div className="spp-process-header">
        <div className="spp-process-header__title-block">
          <span className="spp-process-header__icon"><ChartLine size={20} /></span>
          <div>
            <p className="spp-process-header__title">Production Analysis</p>
            <p className="spp-process-header__subtitle">
              Critical-analysis over the trace graph — stuck lots, Ops⇄Legacy divergence, qty anomalies, rejection hot-spots, yield &amp; cycle times
            </p>
          </div>
        </div>
        <div className="spp-process-header__meta"><Tag type="purple">Trace Graph · Phase 2/3</Tag></div>
      </div>
      <div className="spp-process-body">
        <Tabs selectedIndex={idx} onChange={(e) => setIdx(e.selectedIndex)}>
          <TabList aria-label="Analysis views" contained>
            {PANELS.map((p) => <Tab key={p.key}>{p.label}</Tab>)}
          </TabList>
          <TabPanels>
            {PANELS.map((p, i) => (
              <TabPanel key={p.key}><Panel def={p} active={idx === i} /></TabPanel>
            ))}
          </TabPanels>
        </Tabs>
      </div>
    </div>
  );
}
