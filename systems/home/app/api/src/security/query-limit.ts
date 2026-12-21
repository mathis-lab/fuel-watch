// Taille maximale d'une requête GraphQL. Le schéma n'a pas de cycle, donc pas de requête
// infiniment profonde ; l'abus possible est la largeur : des centaines d'alias du même champ
// coûteux (carte des stations, historique…) dans une seule requête. On compte chaque champ
// sélectionné, fragments dépliés, hors introspection (bornée par le schéma, utile à GraphiQL).
import {
  GraphQLError,
  Kind,
  type ASTVisitor,
  type FragmentDefinitionNode,
  type SelectionSetNode,
  type ValidationContext,
} from "graphql";
import type { Plugin } from "graphql-yoga";

/** Les requêtes de la home sélectionnent moins de 80 champs. */
export const MAX_FIELDS = 200;

function countFields(
  set: SelectionSetNode | undefined,
  fragments: Record<string, FragmentDefinitionNode>,
  seen: ReadonlySet<string>,
): number {
  if (!set) return 0;
  let total = 0;
  for (const sel of set.selections) {
    if (sel.kind === Kind.FIELD) {
      if (sel.name.value.startsWith("__")) continue;
      total += 1 + countFields(sel.selectionSet, fragments, seen);
    } else if (sel.kind === Kind.INLINE_FRAGMENT) {
      total += countFields(sel.selectionSet, fragments, seen);
    } else {
      const name = sel.name.value;
      const frag = fragments[name];
      // Un fragment qui s'inclut lui-même est refusé par la validation standard.
      if (frag && !seen.has(name)) {
        total += countFields(frag.selectionSet, fragments, new Set([...seen, name]));
      }
    }
  }
  return total;
}

export function queryLimitRule(maxFields: number) {
  return (context: ValidationContext): ASTVisitor => ({
    OperationDefinition(node) {
      const fragments: Record<string, FragmentDefinitionNode> = {};
      for (const def of context.getDocument().definitions) {
        if (def.kind === Kind.FRAGMENT_DEFINITION) fragments[def.name.value] = def;
      }
      const fields = countFields(node.selectionSet, fragments, new Set());
      if (fields > maxFields) {
        context.reportError(
          new GraphQLError(`Requête trop large : ${fields} champs, ${maxFields} au plus.`, {
            nodes: [node],
          }),
        );
      }
    },
  });
}

export function useQueryLimit(maxFields: number = MAX_FIELDS): Plugin {
  return {
    onValidate({ addValidationRule }) {
      addValidationRule(queryLimitRule(maxFields));
    },
  };
}
