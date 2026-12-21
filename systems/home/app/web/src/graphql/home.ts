import { graphql } from "@/gql";

export const HomeQuery = graphql(`
  query Home($skill: Skill) {
    profile {
      name
      headline
      summary
      links {
        label
        url
      }
    }
    projects(skill: $skill) {
      slug
      name
      tagline
      pitch
      status
      skills {
        skill
        level
      }
      stack
      highlights
      links {
        label
        url
      }
    }
  }
`);
