import { StrictMode, useMemo, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { createApiClient } from "./client.js";
import { HistoryChart } from "./HistoryChart.js";
import { TokenForm } from "./TokenForm.js";
import { createTokenStore } from "./token.js";

const tokens = createTokenStore();

function App() {
  const token = useSyncExternalStore(tokens.subscribe, tokens.get, () => null);
  const client = useMemo(() => createApiClient({ baseUrl: "/api", getToken: tokens.get }), []);
  return token === null ? <TokenForm store={tokens} /> : <HistoryChart client={client} />;
}

const container = document.getElementById("root");
if (container === null) throw new Error("missing #root element");
createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
