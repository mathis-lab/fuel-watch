import { graphql } from "@/gql";

export const AgentStatusQuery = graphql(`
  query AgentStatus {
    agent {
      available
      model
    }
  }
`);

export const AskSubscription = graphql(`
  subscription Ask($question: String!, $history: [ChatTurnInput!]) {
    ask(question: $question, history: $history) {
      __typename
      ... on AgentText {
        delta
      }
      ... on AgentToolCall {
        id
        name
        input
      }
      ... on AgentToolResult {
        id
        name
        isError
        content
      }
      ... on AgentWarning {
        message
      }
      ... on AgentDone {
        stopReason
        model
        steps
        inputTokens
        outputTokens
        cacheReadTokens
        cacheWriteTokens
      }
      ... on AgentError {
        message
        retryable
      }
    }
  }
`);
