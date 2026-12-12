// A banner on every page of the staging copy (built with MW_STAGING=1), so nobody mistakes it for the live site.
const STAGING = process.env.STAGING === "1" || process.env.STAGING === "true";

export default function StagingBanner() {
  if (!STAGING) return null;
  return (
    <div
      role="note"
      style={{
        position: "fixed", bottom: 12, left: "50%", transform: "translateX(-50%)", zIndex: 2000,
        background: "#b45309", color: "#fff", padding: "6px 14px", borderRadius: 999,
        font: "600 13px/1.3 system-ui, sans-serif", boxShadow: "0 2px 8px rgba(0,0,0,.25)",
        pointerEvents: "none", whiteSpace: "nowrap",
      }}
    >
      STAGING COPY · changes here do not reach the live site · email goes only to testers
    </div>
  );
}
