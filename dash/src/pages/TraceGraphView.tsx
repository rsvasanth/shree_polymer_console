import { useMemo, useState, useRef, useEffect } from "react";
import { ZoomIn, ZoomOut, Reset } from "@carbon/icons-react";
import { IconButton } from "@carbon/react";

// ── Types (mirror trace_graph.trace_identity output) ────────────────────────
interface TraceEdge {
  input_identity: string;
  output_identity: string;
  process_code: string;
  edge_type?: string; // transform | split | merge | bridge | inspection
  stage?: string;
  regime?: string; // compound | lot | bridge
  is_pool?: number;
  input_item?: string;
  output_item?: string;
  qty_in?: number;
  qty_out?: number;
  uom?: string;
  ops_status?: string;
  legacy_status?: string;
}
interface TraceNode {
  identity: string;
  item?: string;
  regime?: string;
  stages?: string[];
  is_pool?: number;
}
interface TraceResult {
  root: string;
  found: boolean;
  anchor_kind?: "item" | "identity";
  instances?: string[];
  nodes: TraceNode[];
  edges: TraceEdge[];
}

// ── Regime / edge palette (Carbon tokens) ───────────────────────────────────
const REGIME = {
  compound: { stroke: "#8a3ffc", label: "Compound" },
  lot: { stroke: "#4589ff", label: "Lot" },
  bridge: { stroke: "#ee5396", label: "Bridge" },
} as const;
const regimeStroke = (r?: string) =>
  (REGIME as any)[r || ""]?.stroke || "var(--cds-border-strong, #8d8d8d)";

// ── Layout constants ────────────────────────────────────────────────────────
const COL_W = 214;
const ROW_H = 82;
const NODE_W = 180;
const NODE_H = 48;
const PAD = 32;

// Production-phase order — used to place nodes that carry no forward/back link
// (e.g. an inspection-only "process touch") in their stage column instead of
// piling at column 0.
const STAGE_ORDER: Record<string, number> = {
  mixing: 0, sheeting: 1, blanking: 2, workplanning: 3,
  moulding: 4, deflash: 5, finishing: 6, packing: 7,
};

// Layered longest-path layout. Every edge points parent→child (left→right), so
// raw material sits far left and cartons far right; depth = genealogy distance.
function useLayout(result: TraceResult) {
  return useMemo(() => {
    const meta = new Map<string, TraceNode>();
    result.nodes.forEach((n) => meta.set(n.identity, n));

    const ids = new Set<string>(meta.keys());
    const links: TraceEdge[] = [];
    const selfTouch = new Map<string, Set<string>>(); // inspection / pass-through
    result.edges.forEach((e) => {
      if (!e.input_identity || !e.output_identity) return;
      ids.add(e.input_identity);
      ids.add(e.output_identity);
      if (e.input_identity === e.output_identity) {
        const s = selfTouch.get(e.output_identity) || new Set<string>();
        s.add(e.stage || e.process_code);
        selfTouch.set(e.output_identity, s);
      } else {
        links.push(e);
      }
    });

    const parents = new Map<string, Set<string>>();
    ids.forEach((id) => parents.set(id, new Set()));
    links.forEach((e) => parents.get(e.output_identity)!.add(e.input_identity));

    // Longest path from any source, with a cycle guard (bridge + recycle safe).
    const layer = new Map<string, number>();
    const visiting = new Set<string>();
    const calc = (id: string): number => {
      if (layer.has(id)) return layer.get(id)!;
      if (visiting.has(id)) return 0;
      visiting.add(id);
      let L = 0;
      parents.get(id)!.forEach((p) => (L = Math.max(L, calc(p) + 1)));
      visiting.delete(id);
      layer.set(id, L);
      return L;
    };
    ids.forEach(calc);

    // Re-home isolated nodes (only ever in a self-edge / inspection touch, so no
    // link constrains them) to their production-stage column, else they all
    // collapse into column 0 as an unreadable vertical pile.
    const linked = new Set<string>();
    links.forEach((e) => {
      linked.add(e.input_identity);
      linked.add(e.output_identity);
    });
    ids.forEach((id) => {
      if (linked.has(id)) return;
      const st = meta.get(id)?.stages?.[0];
      const so = st != null ? STAGE_ORDER[st] : undefined;
      if (so != null) layer.set(id, so);
    });

    const cols = new Map<number, string[]>();
    ids.forEach((id) => {
      const L = layer.get(id)!;
      (cols.get(L) || cols.set(L, []).get(L)!).push(id);
    });
    const rank = { compound: 0, bridge: 1, lot: 2 } as Record<string, number>;
    cols.forEach((arr) =>
      arr.sort((a, b) => {
        const ra = rank[meta.get(a)?.regime || ""] ?? 3;
        const rb = rank[meta.get(b)?.regime || ""] ?? 3;
        return ra - rb || a.localeCompare(b);
      })
    );

    const pos = new Map<string, { x: number; y: number }>();
    let maxLayer = 0;
    let maxRows = 0;
    cols.forEach((arr, L) => {
      maxLayer = Math.max(maxLayer, L);
      maxRows = Math.max(maxRows, arr.length);
      arr.forEach((id, row) => pos.set(id, { x: L, y: row }));
    });

    return {
      meta,
      links,
      selfTouch,
      pos,
      width: PAD * 2 + (maxLayer + 1) * COL_W,
      height: PAD * 2 + Math.max(1, maxRows) * ROW_H,
    };
  }, [result]);
}

const cx = (x: number) => PAD + x * COL_W;
const cy = (y: number) => PAD + y * ROW_H;
const clip = (s: string, n = 22) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

export default function TraceGraphView({
  result,
  onNodeClick,
}: {
  result: TraceResult;
  onNodeClick: (identity: string) => void;
}) {
  const { meta, links, selfTouch, pos, width, height } = useLayout(result);
  const [zoom, setZoom] = useState(1);
  const canvasRef = useRef<HTMLDivElement>(null);

  // Fit the graph to the available width on load / when the graph changes, so a
  // wide genealogy starts fully visible instead of scrolled off the right edge.
  useEffect(() => {
    const avail = (canvasRef.current?.clientWidth || 0) - 24;
    if (avail > 0 && width > avail) {
      setZoom(Math.max(0.4, +(avail / width).toFixed(2)));
    } else {
      setZoom(1);
    }
  }, [width]);

  const anchorIds = new Set(
    result.anchor_kind === "item"
      ? (result.instances || [])
      : [result.root, result.root.toUpperCase()]
  );

  return (
    <div className="spp-graph">
      <div className="spp-graph__toolbar">
        <div className="spp-graph__legend">
          <span><i style={{ background: REGIME.compound.stroke }} /> Compound</span>
          <span><i style={{ background: REGIME.bridge.stroke }} /> Bridge</span>
          <span><i style={{ background: REGIME.lot.stroke }} /> Lot</span>
          <span className="spp-graph__legend-pool"><i /> Cut-bit pool</span>
        </div>
        <div className="spp-graph__zoom">
          <IconButton label="Zoom out" size="sm" kind="ghost"
            onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.15).toFixed(2)))}>
            <ZoomOut />
          </IconButton>
          <span>{Math.round(zoom * 100)}%</span>
          <IconButton label="Zoom in" size="sm" kind="ghost"
            onClick={() => setZoom((z) => Math.min(1.6, +(z + 0.15).toFixed(2)))}>
            <ZoomIn />
          </IconButton>
          <IconButton label="Reset zoom" size="sm" kind="ghost" onClick={() => setZoom(1)}>
            <Reset />
          </IconButton>
        </div>
      </div>

      <div className="spp-graph__canvas" ref={canvasRef}>
        <svg
          width={width * zoom}
          height={height * zoom}
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label="Production genealogy graph"
        >
          {/* edges */}
          {links.map((e, i) => {
            const s = pos.get(e.input_identity);
            const d = pos.get(e.output_identity);
            if (!s || !d) return null;
            const x1 = cx(s.x) + NODE_W;
            const y1 = cy(s.y) + NODE_H / 2;
            const x2 = cx(d.x);
            const y2 = cy(d.y) + NODE_H / 2;
            const mx = (x1 + x2) / 2;
            const isBridge = e.edge_type === "bridge";
            const stroke = isBridge ? REGIME.bridge.stroke : regimeStroke(e.regime);
            const pool = !!e.is_pool;
            return (
              <path
                key={i}
                d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`}
                fill="none"
                stroke={stroke}
                strokeWidth={isBridge ? 2.5 : 1.6}
                strokeDasharray={pool ? "4 4" : isBridge ? "" : ""}
                opacity={pool ? 0.35 : 0.75}
                markerEnd="url(#spp-arrow)"
              />
            );
          })}
          <defs>
            <marker id="spp-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4"
              orient="auto" markerUnits="userSpaceOnUse">
              <path d="M0,0 L8,4 L0,8 Z" fill="var(--cds-border-strong, #8d8d8d)" />
            </marker>
          </defs>

          {/* nodes */}
          {[...pos.entries()].map(([id, p]) => {
            const n = meta.get(id);
            const pool = !!n?.is_pool;
            const stroke = regimeStroke(n?.regime);
            const isAnchor = anchorIds.has(id);
            const touches = selfTouch.get(id);
            const x = cx(p.x);
            const y = cy(p.y);
            return (
              <g
                key={id}
                transform={`translate(${x},${y})`}
                className="spp-graph__node"
                onClick={() => onNodeClick(id)}
                opacity={pool ? 0.6 : 1}
              >
                <title>
                  {id}
                  {n?.item ? ` · ${n.item}` : ""}
                  {n?.regime ? ` · ${n.regime}` : ""}
                  {n?.stages?.length ? ` · ${n.stages.join(" › ")}` : ""}
                  {pool ? " · recycled cut-bit pool" : ""}
                </title>
                <rect
                  width={NODE_W}
                  height={NODE_H}
                  rx={6}
                  fill="var(--cds-layer-01, #262626)"
                  stroke={isAnchor ? "var(--cds-text-primary, #f4f4f4)" : stroke}
                  strokeWidth={isAnchor ? 2.5 : 1.4}
                  strokeDasharray={pool ? "5 3" : ""}
                />
                <rect width={4} height={NODE_H} rx={2} fill={stroke} />
                <text x={14} y={19} className="spp-graph__node-id">
                  {clip(id)}
                </text>
                <text x={14} y={35} className="spp-graph__node-sub">
                  {clip(
                    [n?.item, ...(n?.stages || []).slice(0, 1)].filter(Boolean).join(" · "),
                    26
                  )}
                </text>
                {pool && (
                  <text x={NODE_W - 8} y={19} textAnchor="end" className="spp-graph__node-tag">
                    pool
                  </text>
                )}
                {touches && touches.size > 0 && (
                  <circle cx={NODE_W - 10} cy={NODE_H - 10} r={5}
                    fill="var(--cds-support-info, #4589ff)">
                    <title>{`Inspection / touch: ${[...touches].join(", ")}`}</title>
                  </circle>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
