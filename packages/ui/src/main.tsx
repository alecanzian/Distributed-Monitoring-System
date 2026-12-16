import { StrictMode, useMemo, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { createApiClient } from "./client.js";
import { DrillDown } from "./DrillDown.js";
import { HistoryChart } from "./HistoryChart.js";
import { TokenForm } from "./TokenForm.js";
import { createTokenStore } from "./token.js";

const tokens = createTokenStore();

function App() {
  const token = useSyncExternalStore(tokens.subscribe, tokens.get, () => null);
  const client = useMemo(() => createApiClient({ baseUrl: "/api", getToken: tokens.get }), []);
  const [tab, setTab] = useState<"history" | "machine">("history");

  if (token === null) return <TokenForm store={tokens} />;

  return (
    <>
      <nav>
        <button type="button" aria-pressed={tab === "history"} onClick={() => setTab("history")}>
          History
        </button>{" "}
        <button type="button" aria-pressed={tab === "machine"} onClick={() => setTab("machine")}>
          Latest values
        </button>
      </nav>
      {tab === "history" ? <HistoryChart client={client} /> : <DrillDown client={client} />}
    </>
  );
}

const container = document.getElementById("root");
if (container === null) throw new Error("missing #root element");
createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
