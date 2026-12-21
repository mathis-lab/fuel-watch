// Chat de la home : une question en langage naturel sur Legidata et Fuel Watch, l'agent
// (systems/agent) répond avec les outils des deux serveurs MCP, en streaming (subscription `ask`).
import { ArrowUp, Square, TriangleAlert, Wrench } from "lucide-react";
import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from "react";
import { useClient, useQuery } from "urql";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { AgentStatusQuery, AskSubscription } from "@/graphql/agent";
import {
  type AssistantMessage,
  applyEvent,
  type ChatMessage,
  emptyAnswer,
  stopNotes,
  tokensDetail,
  totalTokens,
  suggestions,
  type ToolCall,
  toHistory,
  toolLabels,
} from "@/lib/chat";
import { formatCount } from "@/lib/format";
import { Markdown } from "./markdown";

const MAX_QUESTION = 1000;

function Tool({ tool }: { tool: ToolCall }) {
  return (
    <details className="group rounded-md border bg-muted/40 text-xs">
      <summary className="flex cursor-pointer items-center gap-2 px-2.5 py-1.5 select-none">
        <Wrench className="size-3.5 text-muted-foreground" />
        <span className="font-medium">{toolLabels[tool.name] ?? tool.name}</span>
        {tool.result === undefined && <span className="text-muted-foreground">en cours…</span>}
        {tool.isError && <span className="text-red-600 dark:text-red-400">erreur</span>}
      </summary>
      <div className="flex flex-col gap-1.5 border-t px-2.5 py-2 font-mono">
        <p className="break-all text-muted-foreground">
          {tool.name}({tool.input})
        </p>
        {tool.result !== undefined && (
          <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all">{tool.result}</pre>
        )}
      </div>
    </details>
  );
}

function Answer({ message, streaming }: { message: AssistantMessage; streaming: boolean }) {
  const note = message.done && stopNotes[message.done.stopReason];
  return (
    <div className="flex flex-col gap-2">
      {message.tools.length > 0 && (
        <div className="flex flex-col gap-1.5">
          {message.tools.map((t) => (
            <Tool key={t.id} tool={t} />
          ))}
        </div>
      )}
      {message.warnings.map((w) => (
        <p key={w} className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <TriangleAlert className="size-3.5" /> {w}
        </p>
      ))}
      {message.text ? (
        <Markdown text={message.text} />
      ) : (
        streaming && <p className="text-sm text-muted-foreground">Réflexion…</p>
      )}
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
      {message.error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {message.error}
        </p>
      )}
      {message.done && (
        <p className="text-xs text-muted-foreground tabular-nums">
          {message.done.model} · {message.done.steps} appel{message.done.steps > 1 ? "s" : ""} au
          modèle ·{" "}
          <span title={tokensDetail(message.done)}>
            {formatCount(totalTokens(message.done))} tokens
          </span>
        </p>
      )}
    </div>
  );
}

export function ChatSection() {
  const client = useClient();
  const [{ data }] = useQuery({ query: AgentStatusQuery });
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [question, setQuestion] = useState("");
  const [streaming, setStreaming] = useState(false);
  const stop = useRef<(() => void) | null>(null);
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => () => stop.current?.(), []);
  useEffect(() => {
    if (messages.length > 0) bottom.current?.scrollIntoView({ block: "nearest" });
  }, [messages]);

  // Chat non branché sur ce déploiement : la section n'existe pas.
  if (!data?.agent) return null;
  const available = data.agent.available;

  /** Remplace la réponse en cours (dernier message) par sa version suivante. */
  const update = (next: (m: AssistantMessage) => AssistantMessage) =>
    setMessages((all) => {
      const last = all.at(-1);
      return last?.role === "assistant" ? [...all.slice(0, -1), next(last)] : all;
    });

  const finish = () => {
    stop.current?.();
    stop.current = null;
    setStreaming(false);
  };

  const send = (text: string) => {
    const q = text.trim();
    if (!q || streaming || !available) return;
    const history = toHistory(messages);
    setMessages((all) => [...all, { role: "user", text: q }, emptyAnswer()]);
    setQuestion("");
    setStreaming(true);
    const { unsubscribe } = client
      .subscription(AskSubscription, { question: q, history })
      .subscribe((result) => {
        if (result.error) {
          update((m) => ({ ...m, error: "Le chat ne répond pas, réessayer plus tard." }));
          finish();
          return;
        }
        const event = result.data?.ask;
        if (event) update((m) => applyEvent(m, event));
        if (
          event?.__typename === "AgentDone" ||
          event?.__typename === "AgentError" ||
          result.hasNext === false
        ) {
          finish();
        }
      });
    stop.current = unsubscribe;
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    send(question);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send(question);
    }
  };

  return (
    <section aria-labelledby="chat-title">
      <Card>
        <CardHeader>
          <CardTitle id="chat-title" className="flex flex-wrap items-center gap-2 text-xl">
            Interroger les données
            <Badge variant="outline">agent · MCP</Badge>
          </CardTitle>
          <CardDescription className="max-w-3xl">
            Une question sur les lois (Legidata) ou les prix des carburants (Fuel Watch) : un agent
            (un LLM open source qui tourne sur le GPU du homelab) choisit les outils des deux
            serveurs MCP du portfolio, lit les données et répond en citant ses sources. Chaque appel
            d'outil est affiché, résultat compris.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {!available && (
            <p className="text-sm text-muted-foreground">
              Le chat est fermé pour le moment (modèle non configuré ou budget du jour atteint).
            </p>
          )}

          {messages.length === 0 && available && (
            <div className="flex flex-wrap gap-2">
              {suggestions.map((s) => (
                <Button
                  key={s}
                  size="sm"
                  variant="outline"
                  className="h-auto max-w-full shrink whitespace-normal py-1.5 text-left"
                  onClick={() => send(s)}
                >
                  {s}
                </Button>
              ))}
            </div>
          )}

          {messages.length > 0 && (
            <div
              className="flex max-h-[32rem] flex-col gap-4 overflow-y-auto pr-1"
              aria-live="polite"
            >
              {messages.map((m, i) =>
                m.role === "user" ? (
                  <p
                    key={i}
                    className="max-w-[85%] self-end rounded-lg bg-primary px-3 py-2 text-sm whitespace-pre-wrap text-primary-foreground"
                  >
                    {m.text}
                  </p>
                ) : (
                  <div key={i} className="max-w-[95%] text-sm">
                    <Answer message={m} streaming={streaming && i === messages.length - 1} />
                  </div>
                ),
              )}
              <div ref={bottom} />
            </div>
          )}

          <form onSubmit={onSubmit} className="flex items-end gap-2">
            <Textarea
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={onKeyDown}
              maxLength={MAX_QUESTION}
              rows={1}
              placeholder="Où le gazole est-il le moins cher autour de Nantes ?"
              aria-label="Question"
              disabled={!available}
              className="max-h-40 min-h-10 resize-none"
            />
            {streaming ? (
              <Button
                type="button"
                size="icon"
                variant="outline"
                aria-label="Arrêter"
                onClick={finish}
              >
                <Square />
              </Button>
            ) : (
              <Button
                type="submit"
                size="icon"
                aria-label="Envoyer"
                disabled={!available || question.trim() === ""}
              >
                <ArrowUp />
              </Button>
            )}
          </form>
          <p className="text-xs text-muted-foreground">
            Les réponses viennent d'un modèle : elles peuvent se tromper, les sources citées font
            foi.
          </p>
        </CardContent>
      </Card>
    </section>
  );
}
