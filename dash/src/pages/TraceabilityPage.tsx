import { useState } from "react";
import {
  Search,
  Button,
  Tag,
  InlineLoading,
  InlineNotification,
  Tile,
  Layer,
  ContentSwitcher,
  Switch,
} from "@carbon/react";
import { Types, ArrowDown, ChartRelationship, ListBulleted } from "@carbon/icons-react";
import { frappe } from "@/lib/frappe";
import TraceGraphView from "./TraceGraphView";

interface TraceEdge {
  input_identity: string;
  output_identity: string;
  process_code: string;
  edge_type?: string;   // transform | split | merge | bridge | inspection
  stage?: string;       // mixing | sheeting | blanking | workplanning | moulding | deflash | finishing | packing
  regime?: string;      // compound | lot | bridge
  input_item?: string;
  output_item?: string;
  posting_datetime?: string;
  qty_in?: number;
  qty_out?: number;
  uom?: string;
  operator?: string;
  vendor?: string;
  ops_doc?: string;
  ops_status?: string;
  legacy_doc?: string;
  legacy_status?: string;
}

interface TraceResult {
  root: string;
  found: boolean;
  anchor_kind?: "item" | "identity";
  instances?: string[];
  nodes: { identity: string; item?: string; regime?: string; stages?: string[] }[];
  edges: TraceEdge[];
}

const legStatusTag = (status?: string) => {
  if (!status || status === "Not Applicable") return null;
  const type = status === "Success" ? "green" : status === "Failed" ? "red" : "gray";
  return type;
};

// Colour edges by regime; the bridge is the compound→lot hand-off.
const regimeTag = (regime?: string) =>
  regime === "compound" ? "purple" : regime === "bridge" ? "magenta" : "blue";
const edgeTypeTag = (t?: string) =>
  t === "bridge" ? "magenta" : t === "merge" ? "teal" : t === "split" ? "cyan"
    : t === "inspection" ? "cool-gray" : "outline";

function EdgeRow({ e }: { e: TraceEdge }) {
  const isTransform = e.input_identity !== e.output_identity;
  return (
    <Layer>
      <Tile className="spp-trace-edge">
        <div className="spp-trace-edge__head">
          <span>
            <Tag type={regimeTag(e.regime)} size="sm">{e.process_code}</Tag>
            {e.edge_type && e.edge_type !== "transform" && (
              <Tag type={edgeTypeTag(e.edge_type)} size="sm">{e.edge_type}</Tag>
            )}
            {e.stage && <Tag type="outline" size="sm">{e.stage}</Tag>}
          </span>
          {e.posting_datetime && (
            <span className="spp-trace-edge__time">{e.posting_datetime.slice(0, 16)}</span>
          )}
        </div>
        <div className="spp-trace-edge__flow">
          <span className="spp-trace-edge__id">
            {e.input_identity}
            {e.input_item ? <em> · {e.input_item}</em> : null}
          </span>
          <span className="spp-trace-edge__arrow">→</span>
          <span className="spp-trace-edge__id spp-trace-edge__id--out">
            {isTransform ? e.output_identity : <em>(same — process touch)</em>}
            {isTransform && e.output_item ? <em> · {e.output_item}</em> : null}
          </span>
        </div>
        <div className="spp-trace-edge__meta">
          {e.qty_in != null && (
            <span>{e.qty_in}{isTransform && e.qty_out != null ? ` → ${e.qty_out}` : ""} {e.uom || ""}</span>
          )}
          {e.operator && <span>· {e.operator}</span>}
          {e.vendor && <span>· vendor {e.vendor}</span>}
          {legStatusTag(e.ops_status) && (
            <Tag type={legStatusTag(e.ops_status)!} size="sm">Ops {e.ops_doc || e.ops_status}</Tag>
          )}
          {legStatusTag(e.legacy_status) && (
            <Tag type={legStatusTag(e.legacy_status)!} size="sm">Legacy {e.legacy_status}</Tag>
          )}
        </div>
      </Tile>
    </Layer>
  );
}

export default function TraceabilityPage() {
  const [identity, setIdentity] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<TraceResult | null>(null);
  const [view, setView] = useState<"graph" | "list">("graph");

  const runTrace = async (value?: string) => {
    const id = (value ?? identity).trim();
    if (!id) return;
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await frappe.call(
        "shree_polymer_console.shree_polymer_console.trace_graph.trace_identity",
        { anchor: id, direction: "both" }
      );
      setResult(res.message as TraceResult);
    } catch (err: any) {
      setError(err?.message || "Trace failed");
    } finally {
      setLoading(false);
    }
  };

  // Edges arrive chronologically from the API — the genealogy reads
  // top (earliest / most upstream) to bottom (latest / most downstream).
  const edges = result?.edges ?? [];

  return (
    <div className="spp-process-screen">
      <div className="spp-process-header">
        <div className="spp-process-header__title-block">
          <span className="spp-process-header__icon">
            <Types size={20} />
          </span>
          <div>
            <p className="spp-process-header__title">Production Traceback</p>
            <p className="spp-process-header__subtitle">
              Scan any identity (carton, F/P/T lot, sub-lot, compound) — or an item code (e.g. C_6122) — for full genealogy across the compound→lot bridge
            </p>
          </div>
        </div>
        <div className="spp-process-header__meta">
          <Tag type="purple">Console Trace Graph</Tag>
        </div>
      </div>

      <div className="spp-process-body">
        <div className="spp-trace-search">
          <Search
            size="lg"
            labelText="Identity"
            placeholder="e.g. PK-20260723123510, F26G18X22-8, P26G18X22, C_26G22X1, 26G14X566"
            value={identity}
            onChange={(e) => setIdentity(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && runTrace()}
          />
          <Button onClick={() => runTrace()} disabled={loading || !identity.trim()}>
            Trace
          </Button>
        </div>

        {loading && <InlineLoading description="Walking the production graph…" />}

        {error && (
          <InlineNotification kind="error" title="Trace error" subtitle={error} lowContrast />
        )}

        {result && !result.found && (
          <InlineNotification
            kind="info"
            title="No genealogy found"
            subtitle={`No trace edges reference "${result.root}". It may predate the trace graph (forward-only) or not have completed on Ops yet.`}
            lowContrast
          />
        )}

        {result && result.found && (
          <>
            <div className="spp-trace-summary">
              <Tag type={result.anchor_kind === "item" ? "purple" : "high-contrast"}>
                {result.anchor_kind === "item" ? "Item entry" : "Instance"}
              </Tag>
              {result.anchor_kind === "item" && (
                <Tag type="cool-gray">{(result.instances || []).length} instances</Tag>
              )}
              <Tag type="high-contrast">{result.nodes.length} identities</Tag>
              <Tag type="gray">{result.edges.length} steps</Tag>
            </div>
            {result.anchor_kind === "item" && (result.instances || []).length > 0 && (
              <div className="spp-trace-instances">
                <ArrowDown size={12} /> instances of <strong>{result.root}</strong>:{" "}
                {(result.instances || []).map((inst) => (
                  <Tag key={inst} type="purple" size="sm" onClick={() => runTrace(inst)}
                       style={{ cursor: "pointer" }}>{inst}</Tag>
                ))}
              </div>
            )}

            <div className="spp-trace-viewswitch">
              <ContentSwitcher
                size="sm"
                selectedIndex={view === "graph" ? 0 : 1}
                onChange={({ index }) => setView(index === 0 ? "graph" : "list")}
              >
                <Switch name="graph" text="Graph">
                  <ChartRelationship size={16} />
                </Switch>
                <Switch name="list" text="List">
                  <ListBulleted size={16} />
                </Switch>
              </ContentSwitcher>
            </div>

            {view === "graph" ? (
              result.anchor_kind === "item" && (result.instances || []).length > 3 ? (
                <div className="spp-graph-itemhint">
                  <p>
                    <strong>{result.root}</strong> spans{" "}
                    {(result.instances || []).length} production instances — too many
                    to graph legibly at once. Pick an instance above to view its
                    genealogy, or switch to <strong>List</strong> for the full history.
                  </p>
                </div>
              ) : (
                <TraceGraphView result={result} onNodeClick={(id) => runTrace(id)} />
              )
            ) : (
              <div className="spp-trace-list">
                {edges.map((e, i) => (
                  <EdgeRow key={i} e={e} />
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
