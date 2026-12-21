// Rendu du Markdown des réponses, limité à ce que l'agent écrit (paragraphes, listes, titres,
// tableaux, gras, code, liens). Construit des éléments React, jamais de HTML injecté : le texte
// peut citer des données externes (titre d'amendement, nom de station).
import { Fragment, type ReactNode } from "react";

const INLINE = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)\s]+\)|https?:\/\/[^\s)]+)/g;

function inline(text: string): ReactNode[] {
  return text.split(INLINE).map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return <strong key={i}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code key={i} className="rounded bg-muted px-1 py-0.5 text-[0.85em]">
          {part.slice(1, -1)}
        </code>
      );
    }
    const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(part);
    const href = link ? link[2] : /^https?:\/\//.test(part) ? part : null;
    // Seuls les liens http(s) deviennent cliquables (pas de javascript: ni data:).
    if (href && /^https?:\/\//.test(href)) {
      return (
        <a
          key={i}
          href={href}
          target="_blank"
          rel="noreferrer noopener"
          className="underline underline-offset-4"
        >
          {link ? link[1] : part}
        </a>
      );
    }
    return <Fragment key={i}>{part}</Fragment>;
  });
}

const cells = (row: string) =>
  row
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((c) => c.trim());

function block(lines: string[], key: number): ReactNode {
  const first = lines[0] ?? "";
  if (/^#{1,6} /.test(first)) {
    return (
      <p key={key} className="font-semibold">
        {inline(first.replace(/^#+ /, ""))}
      </p>
    );
  }
  if (lines.every((l) => /^\s*[-*] /.test(l))) {
    return (
      <ul key={key} className="list-disc space-y-1 pl-5">
        {lines.map((l, i) => (
          <li key={i}>{inline(l.replace(/^\s*[-*] /, ""))}</li>
        ))}
      </ul>
    );
  }
  if (lines.every((l) => /^\s*\d+[.)] /.test(l))) {
    return (
      <ol key={key} className="list-decimal space-y-1 pl-5">
        {lines.map((l, i) => (
          <li key={i}>{inline(l.replace(/^\s*\d+[.)] /, ""))}</li>
        ))}
      </ol>
    );
  }
  if (
    lines.length >= 2 &&
    lines.every((l) => l.trim().startsWith("|")) &&
    /^[\s|:-]+$/.test(lines[1] ?? "")
  ) {
    const [head, , ...rows] = lines;
    return (
      <div key={key} className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b">
              {cells(head ?? "").map((c, i) => (
                <th key={i} className="px-2 py-1 font-medium">
                  {inline(c)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-b last:border-0">
                {cells(r).map((c, j) => (
                  <td key={j} className="px-2 py-1 tabular-nums">
                    {inline(c)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return (
    <p key={key}>
      {lines.map((l, i) => (
        <Fragment key={i}>
          {i > 0 && <br />}
          {inline(l)}
        </Fragment>
      ))}
    </p>
  );
}

/** Découpe en blocs (lignes vides, ou changement de nature : liste, tableau, titre). */
export function Markdown({ text }: { text: string }) {
  const blocks: string[][] = [];
  const kind = (l: string) =>
    /^#{1,6} /.test(l)
      ? "h"
      : /^\s*[-*] /.test(l)
        ? "ul"
        : /^\s*\d+[.)] /.test(l)
          ? "ol"
          : l.trim().startsWith("|")
            ? "table"
            : "p";
  let current: string[] = [];
  for (const line of text.split("\n")) {
    if (line.trim() === "") {
      if (current.length) blocks.push(current);
      current = [];
      continue;
    }
    const last = current.at(-1);
    if (last !== undefined && (kind(line) !== kind(last) || kind(line) === "h")) {
      blocks.push(current);
      current = [];
    }
    current.push(line);
  }
  if (current.length) blocks.push(current);
  return <div className="flex flex-col gap-2 leading-relaxed">{blocks.map(block)}</div>;
}
