import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";

createRoot(document.getElementById("root")!).render(<App />);

// The staging copy (built with MW_STAGING=1) shows a banner on every page, so nobody mistakes it for the live app.
if (["1", "true"].includes(import.meta.env.VITE_MW_STAGING)) {
  const b = document.createElement("div");
  b.setAttribute("role", "note");
  b.textContent = "STAGING COPY · changes here do not reach the live site · email goes only to testers";
  Object.assign(b.style, {
    position: "fixed", bottom: "12px", left: "50%", transform: "translateX(-50%)", zIndex: "2000",
    background: "#b45309", color: "#fff", padding: "6px 14px", borderRadius: "999px",
    font: "600 13px/1.3 system-ui, sans-serif", boxShadow: "0 2px 8px rgba(0,0,0,.25)", pointerEvents: "none",
    width: "max-content", maxWidth: "calc(100vw - 24px)", whiteSpace: "normal", textAlign: "center",
  });
  document.body.appendChild(b);
}
