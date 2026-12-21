import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Provider } from "urql";
import { App } from "@/App";
import { client } from "@/lib/urql";
import "./index.css";

const root = document.getElementById("root");
if (!root) throw new Error("#root absent de index.html");

createRoot(root).render(
  <StrictMode>
    <Provider value={client}>
      <App />
    </Provider>
  </StrictMode>,
);
