import { StrictMode, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { TokenForm } from "./TokenForm.js";
import { createTokenStore } from "./token.js";

const tokens = createTokenStore();

function App() {
  const token = useSyncExternalStore(tokens.subscribe, tokens.get, () => null);
  return token === null ? <TokenForm store={tokens} /> : <p>Signed in</p>;
}

const container = document.getElementById("root");
if (container === null) throw new Error("missing #root element");
createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
