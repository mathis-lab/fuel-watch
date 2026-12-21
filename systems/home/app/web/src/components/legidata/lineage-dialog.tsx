import { FileCode2, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  type Layer,
  type LineageCode,
  type LineageNode,
  type LineageTest,
  singularTests,
} from "@/lib/legidata-lineage";
import { CodeBlock } from "./code-block";

type Props = {
  node: LineageNode | null;
  reads: LineageNode[];
  feeds: LineageNode[];
  layerTitle: Record<Layer, string>;
  code: LineageCode | null;
  codeError: boolean;
  onSelect: (id: string) => void;
  onClose: () => void;
};

const singular = new Map(singularTests.map((t) => [t.name, t]));

/** « dossier_id : not_null, unique » ; un test singulier sur sa ligne avec sa description. */
function TestList({ tests }: { tests: LineageTest[] }) {
  const byColumn = new Map<string, LineageTest[]>();
  for (const t of tests.filter((t) => t.column)) {
    byColumn.set(t.column as string, [...(byColumn.get(t.column as string) ?? []), t]);
  }
  const named = tests.filter((t) => t.name);
  return (
    <ul className="flex flex-col gap-1.5 text-sm">
      {[...byColumn].map(([column, ts]) => (
        <li key={column} className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <span className="font-mono text-xs">{column}</span>
          {ts.map((t) => (
            <Badge key={`${t.kind}${t.to ?? ""}`} variant="outline" className="font-mono">
              {t.to ? `relationships → ${t.to}` : t.kind}
              {t.severity === "warn" && " (avert.)"}
            </Badge>
          ))}
        </li>
      ))}
      {named.map((t) => (
        <li key={t.name} className="flex flex-col gap-0.5">
          <span className="flex flex-wrap items-baseline gap-2">
            <span className="font-mono text-xs">tests/{t.name}.sql</span>
            {t.severity === "warn" && <Badge variant="secondary">avertissement</Badge>}
          </span>
          <span className="text-muted-foreground">{singular.get(t.name as string)?.text}</span>
        </li>
      ))}
    </ul>
  );
}

function NodeChips({
  title,
  nodes,
  onSelect,
}: {
  title: string;
  nodes: LineageNode[];
  onSelect: (id: string) => void;
}) {
  if (nodes.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="w-full text-xs font-medium text-muted-foreground sm:w-16">{title}</span>
      {nodes.map((n) => (
        <button
          key={n.id}
          type="button"
          onClick={() => onSelect(n.id)}
          className="rounded-md border bg-card px-2 py-0.5 font-mono text-xs transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          {n.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Détail d'un nœud du lignage dans une fenêtre modale (<dialog> natif : focus piégé, Échap
 * ferme). Le code arrive du JSON chargé à la première ouverture.
 */
export function LineageDialog({
  node,
  reads,
  feeds,
  layerTitle,
  code,
  codeError,
  onSelect,
  onClose,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (node && !dialog.open) dialog.showModal();
    if (!node && dialog.open) dialog.close();
  }, [node]);

  // En passant d'un nœud à un autre, on repart du haut.
  useEffect(() => {
    // scrollTo rend une promesse dans les navigateurs récents : ne pas la retourner à React.
    if (body.current) body.current.scrollTop = 0;
  }, [node?.id]);

  const source = node ? code?.[node.id] : undefined;

  return (
    <dialog
      ref={ref}
      aria-labelledby="lineage-dialog-title"
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      className="m-auto max-h-[88vh] w-[calc(100%-2rem)] max-w-3xl overflow-hidden rounded-xl border bg-background p-0 text-foreground shadow-2xl backdrop:bg-black/50 backdrop:backdrop-blur-[2px] open:flex open:flex-col open:animate-in open:fade-in-0 open:zoom-in-95"
    >
      {node && (
        <>
          <header className="flex items-start gap-3 border-b px-5 py-4">
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <h3 id="lineage-dialog-title" className="font-mono text-base font-semibold break-all">
                {node.label}
              </h3>
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <Badge variant="secondary">{layerTitle[node.layer]}</Badge>
                <span>{node.kind}</span>
                <span className="flex min-w-0 items-center gap-1 font-mono break-all">
                  <FileCode2 className="size-3.5 shrink-0" aria-hidden />
                  {node.path}
                </span>
              </div>
            </div>
            <Button variant="ghost" size="icon" onClick={onClose} aria-label="Fermer">
              <X />
            </Button>
          </header>

          <div ref={body} className="flex flex-col gap-5 overflow-y-auto px-5 py-4">
            <div className="flex flex-col gap-2 text-sm leading-relaxed">
              <p>{node.text}</p>
              {node.doc && <p className="text-muted-foreground">{node.doc}</p>}
            </div>

            <div className="flex flex-col gap-2">
              <NodeChips title="Lit" nodes={reads} onSelect={onSelect} />
              <NodeChips title="Alimente" nodes={feeds} onSelect={onSelect} />
            </div>

            {node.tests.length > 0 && (
              <section className="flex flex-col gap-2">
                <h4 className="text-sm font-medium">Tests dbt ({node.tests.length})</h4>
                <TestList tests={node.tests} />
              </section>
            )}

            <section className="flex flex-col gap-2">
              <h4 className="text-sm font-medium">Code</h4>
              {source ? (
                <CodeBlock code={source.code} lang={source.lang} />
              ) : (
                <p className="text-sm text-muted-foreground">
                  {codeError ? "Code indisponible : rechargez la page." : "Chargement du code…"}
                </p>
              )}
            </section>
          </div>
        </>
      )}
    </dialog>
  );
}
