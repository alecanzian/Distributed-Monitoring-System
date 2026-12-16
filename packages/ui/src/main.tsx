import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

function App() {
  return <h1>Monitoring</h1>;
}

const container = document.getElementById("root");
if (container === null) throw new Error("missing #root element");
createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
