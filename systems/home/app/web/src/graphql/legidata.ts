import { graphql } from "@/gql";

export const LegidataQuery = graphql(`
  query Legidata {
    legidata {
      dossiers
      laws
      amendments
      statuses {
        status
        count
      }
      amendmentsByYear {
        year
        chamber
        count
        adopted
      }
      imports {
        source
        lastSuccessAt
        failedRuns
      }
    }
    project(slug: "legidata") {
      links {
        label
        url
      }
    }
  }
`);
