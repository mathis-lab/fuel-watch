import { type FocusEvent, type MouseEvent, useMemo, useRef, useState } from "react";
import {
  type Layer,
  type LineageCode,
  type LineageNode,
  layers,
  lineage,
  loadLineageCode,
} from "@/lib/legidata-lineage";
import { cn } from "@/lib/utils";
import { LineageDialog } from "./lineage-dialog";

// Géométrie en unités du viewBox : le SVG s'étire à la largeur de la carte (900 px au moins,
// défilement horizontal en dessous).
const NODE_W = 184;
const NODE_H = 26;
const ROW = 34;
const COL_GAP = 62;
const TOP = 34;

const columns = layers.map((l) => lineage.filter((n) => n.layer === l.id));
const height = TOP + Math.max(...columns.map((c) => c.length)) * ROW;
const width = layers.length * NODE_W + (layers.length - 1) * COL_GAP;

type Placed = LineageNode & { x: number; y: number };

/** Chaque colonne est centrée verticalement sur la hauteur de la plus haute. */
const placed: Placed[] = columns.flatMap((nodes, col) => {
  const offset = (height - TOP - nodes.length * ROW) / 2;
  return nodes.map((n, row) => ({
    ...n,
    x: col * (NODE_W + COL_GAP),
    y: TOP + offset + row * ROW + (ROW - NODE_H) / 2,
  }));
});
const byId = new Map(placed.map((n) => [n.id, n]));
const readers = new Map<string, string[]>();
for (const n of lineage) for (const r of n.reads) readers.set(r, [...(readers.get(r) ?? []), n.id]);

function walk(start: string, next: (id: string) => string[]): Set<string> {
  const seen = new Set<string>();
  const stack = [start];
  while (stack.length) {
    const id = stack.pop() as string;
    for (const n of next(id)) {
      if (seen.has(n)) continue;
      seen.add(n);
      stack.push(n);
    }
  }
  return seen;
}

/** Courbe d'un nœud vers un lecteur ; dans une même colonne, un arc par la droite. */
function edgePath(from: Placed, to: Placed): string {
  const y1 = from.y + NODE_H / 2;
  const y2 = to.y + NODE_H / 2;
  if (from.layer === to.layer) {
    const x = from.x + NODE_W;
    const bulge = 22 + Math.abs(y2 - y1) / 6;
    return `M${x},${y1} C${x + bulge},${y1} ${x + bulge},${y2} ${x},${y2}`;
  }
  const x1 = from.x + NODE_W;
  const x2 = to.x;
  const mid = (x2 - x1) / 2;
  return `M${x1},${y1} C${x1 + mid},${y1} ${x2 - mid},${y2} ${x2},${y2}`;
}

const edges = placed.flatMap((to) => to.reads.map((id) => ({ from: byId.get(id) as Placed, to })));

const layerTitle = Object.fromEntries(layers.map((l) => [l.id, l.title])) as Record<Layer, string>;

const TIP_W = 288;

/** Infobulle : posée sous le nœud (au-dessus s'il est bas), bornée à la largeur du schéma. */
type Tip = { id: string; left: number; top: number; above: boolean };

const nodesOf = (ids: string[]) => ids.map((id) => byId.get(id)).filter((n) => n !== undefined);

function testSummary(n: LineageNode): string | null {
  if (n.tests.length === 0) return null;
  const singular = n.tests.filter((t) => t.kind === "singulier").length;
  const schema = n.tests.length - singular;
  return [
    schema && `${schema} test${schema > 1 ? "s" : ""} de schéma`,
    singular && `${singular} test${singular > 1 ? "s" : ""} métier`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * Lignage dbt de Legidata, du brut chargé à l'API. Survoler ou focaliser un nœud met en avant
 * tout ce qu'il lit (amont) et tout ce qu'il alimente (aval), avec une infobulle ; un clic (ou
 * Entrée) ouvre son détail : description, tests, voisins et code.
 */
export function LineageDiagram() {
  const [hovered, setHovered] = useState<string | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
  const [tip, setTip] = useState<Tip | null>(null);
  const [code, setCode] = useState<LineageCode | null>(null);
  const [codeError, setCodeError] = useState(false);
  const wrapper = useRef<HTMLDivElement>(null);
  const loading = useRef(false);

  const selected = opened ?? hovered;
  const lit = useMemo(() => {
    if (!selected) return null;
    const up = walk(selected, (id) => byId.get(id)?.reads ?? []);
    const down = walk(selected, (id) => readers.get(id) ?? []);
    return new Set([selected, ...up, ...down]);
  }, [selected]);

  function show(id: string, e: MouseEvent<SVGGElement> | FocusEvent<SVGGElement>) {
    setHovered(id);
    const box = wrapper.current?.getBoundingClientRect();
    if (!box) return;
    const r = e.currentTarget.getBoundingClientRect();
    const half = Math.min(TIP_W, box.width) / 2;
    const center = r.left + r.width / 2 - box.left;
    const above = r.bottom - box.top > box.height * 0.62;
    setTip({
      id,
      left: Math.min(Math.max(center, half), box.width - half),
      top: above ? r.top - box.top - 8 : r.bottom - box.top + 8,
      above,
    });
  }

  function open(id: string) {
    setTip(null);
    setOpened(id);
    if (code || loading.current) return;
    loading.current = true;
    loadLineageCode().then(setCode, () => {
      loading.current = false;
      setCodeError(true);
    });
  }

  const tipNode = tip ? byId.get(tip.id) : undefined;
  const openNode = opened ? (byId.get(opened) ?? null) : null;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-muted-foreground">
        Survolez un modèle pour suivre ce qu'il lit et ce qu'il alimente, cliquez pour son code.
        <span className="md:hidden"> Le schéma défile vers la droite.</span>
      </p>
      <div ref={wrapper} className="relative">
        <div className="overflow-x-auto" onScroll={() => setTip(null)}>
          <svg
            viewBox={`-2 0 ${width + 4} ${height}`}
            className="w-full min-w-[900px]"
            role="group"
            aria-label="Lignage des données de Legidata, des schémas bruts aux marts lus par l'API"
            onMouseLeave={() => {
              setHovered(null);
              setTip(null);
            }}
          >
            {layers.map((l, col) => (
              <g key={l.id} transform={`translate(${col * (NODE_W + COL_GAP)},0)`}>
                <text y={12} className="fill-foreground text-[12px] font-medium">
                  {l.title}
                </text>
                <text y={26} className="fill-muted-foreground text-[10px]">
                  {l.detail}
                </text>
              </g>
            ))}

            <g fill="none">
              {edges.map(({ from, to }) => {
                const on = lit?.has(from.id) && lit.has(to.id);
                return (
                  <path
                    key={`${from.id}>${to.id}`}
                    d={edgePath(from, to)}
                    className={cn(
                      "transition-opacity",
                      on ? "stroke-foreground" : "stroke-muted-foreground",
                      lit && !on && "opacity-10",
                    )}
                    strokeWidth={on ? 1.5 : 1}
                    strokeOpacity={on ? 0.9 : 0.4}
                  />
                );
              })}
            </g>

            {placed.map((n) => {
              const dim = lit && !lit.has(n.id);
              const strong = n.layer === "marts" || n.layer === "api";
              return (
                <g
                  key={n.id}
                  transform={`translate(${n.x},${n.y})`}
                  tabIndex={0}
                  role="button"
                  aria-haspopup="dialog"
                  aria-label={`${n.label} (${layerTitle[n.layer]}, ${n.kind}) : ouvrir le détail`}
                  className={cn(
                    "group cursor-pointer outline-none transition-opacity",
                    dim && "opacity-30",
                  )}
                  onMouseEnter={(e) => show(n.id, e)}
                  onFocus={(e) => show(n.id, e)}
                  onBlur={() => setTip(null)}
                  onClick={() => open(n.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      open(n.id);
                    }
                  }}
                >
                  <rect
                    width={NODE_W}
                    height={NODE_H}
                    rx={5}
                    className={cn(
                      "transition-[stroke-width]",
                      strong ? "fill-primary" : "fill-card group-hover:fill-accent",
                      selected === n.id
                        ? "stroke-ring"
                        : strong
                          ? "stroke-primary"
                          : "stroke-border",
                      "group-focus-visible:stroke-ring",
                    )}
                    strokeWidth={selected === n.id ? 2 : 1}
                  />
                  <text
                    x={9}
                    y={NODE_H / 2}
                    dominantBaseline="central"
                    className={cn(
                      "font-mono text-[10.5px]",
                      strong ? "fill-primary-foreground" : "fill-foreground",
                    )}
                  >
                    {n.label}
                  </text>
                  {n.tests.length > 0 && (
                    <circle
                      cx={NODE_W - 10}
                      cy={NODE_H / 2}
                      r={3}
                      className={strong ? "fill-primary-foreground/70" : "fill-muted-foreground"}
                    >
                      <title>{testSummary(n)}</title>
                    </circle>
                  )}
                </g>
              );
            })}
          </svg>
        </div>

        {tip && tipNode && (
          <div
            role="tooltip"
            className="pointer-events-none absolute z-10 flex flex-col gap-1 rounded-lg border bg-card px-3 py-2 text-xs text-card-foreground shadow-lg animate-in fade-in-0 zoom-in-95"
            style={{
              left: tip.left,
              top: tip.top,
              width: TIP_W,
              maxWidth: "100%",
              transform: `translate(-50%, ${tip.above ? "-100%" : "0"})`,
            }}
          >
            <div className="flex items-baseline justify-between gap-2">
              <span className="truncate font-mono font-medium">{tipNode.label}</span>
              <span className="shrink-0 text-muted-foreground">
                {layerTitle[tipNode.layer]} · {tipNode.kind}
              </span>
            </div>
            <p className="line-clamp-3 leading-snug">{tipNode.text}</p>
            <p className="text-muted-foreground">
              {[
                tipNode.reads.length > 0 && `lit ${tipNode.reads.length}`,
                (readers.get(tipNode.id)?.length ?? 0) > 0 &&
                  `alimente ${readers.get(tipNode.id)?.length}`,
                testSummary(tipNode),
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
            <p className="font-medium">Cliquer pour le détail et le code</p>
          </div>
        )}
      </div>

      <LineageDialog
        node={openNode}
        reads={openNode ? nodesOf(openNode.reads) : []}
        feeds={openNode ? nodesOf(readers.get(openNode.id) ?? []) : []}
        layerTitle={layerTitle}
        code={code}
        codeError={codeError}
        onSelect={setOpened}
        onClose={() => {
          setOpened(null);
          setHovered(null);
        }}
      />
    </div>
  );
}
