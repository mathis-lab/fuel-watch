import { cacheExchange, Client, fetchExchange } from "urql";

// Même origine que le front : l'API sert /graphql (proxy Vite en dev).
export const client = new Client({
  url: "/graphql",
  exchanges: [cacheExchange, fetchExchange],
  // Subscriptions (chat) en SSE sur la même requête HTTP que le reste : pas de WebSocket.
  fetchSubscriptions: true,
});
