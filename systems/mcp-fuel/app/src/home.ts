// Client de l'API GraphQL de la home : documents typés (src/gql/, codegen), jamais de requête
// écrite à la main. Une erreur réseau ou GraphQL devient une HomeError, lisible par le modèle.
import type { TypedDocumentNode } from "@graphql-typed-document-node/core";
import { print } from "graphql";

export class HomeError extends Error {}

export type Home = <Result, Variables>(
  document: TypedDocumentNode<Result, Variables>,
  variables: Variables,
) => Promise<Result>;

export type HomeOptions = {
  url: string;
  timeoutMs: number;
  /** Remplacé dans les tests. */
  fetch?: typeof fetch;
};

type GraphQLResponse<Result> = {
  data?: Result | null;
  errors?: { message: string }[];
};

export function createHome({ url, timeoutMs, fetch = globalThis.fetch }: HomeOptions): Home {
  return async <Result, Variables>(
    document: TypedDocumentNode<Result, Variables>,
    variables: Variables,
  ): Promise<Result> => {
    let response: Response;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ query: print(document), variables }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      throw new HomeError(`API de la home injoignable (${(e as Error).name})`);
    }
    if (!response.ok && response.status !== 400) {
      throw new HomeError(`API de la home : HTTP ${response.status}`);
    }
    const body = (await response.json()) as GraphQLResponse<Result>;
    if (body.errors?.length) {
      throw new HomeError(body.errors.map((e) => e.message).join(" ; "));
    }
    if (!body.data) throw new HomeError("API de la home : réponse vide");
    return body.data;
  };
}
