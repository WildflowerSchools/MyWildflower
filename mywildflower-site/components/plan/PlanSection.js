import { Box, ButtonBase } from "@mui/material";

export function PlanSection({ id, title, summary, openSection, onSection, children }) {
  const open = id === openSection;
  return <Box component="section" id={`plan-${id}`} sx={{
    border: "1px solid #E1E7E6", bgcolor: "white", borderRadius: 2, scrollMarginTop: 24, minWidth: 0,
  }}>
    <ButtonBase id={`label-${id}`} aria-controls={`details-${id}`} aria-expanded={open}
      onClick={() => onSection(open ? null : id)}
      sx={{ display: "grid", width: "100%", gap: { xs: .5, sm: 1.5 }, p: 2, textAlign: "left",
        gridTemplateColumns: { xs: "minmax(0,1fr) auto", sm: "minmax(125px,auto) minmax(0,1fr) auto" },
        "&:hover": { bgcolor: "#F6FAFA" }, "&:focus-visible": { outline: "2px solid #007E77" } }}>
      <Box component="span" sx={{ fontSize: 16, fontWeight: 600 }}>{title}</Box>
      <Box component="span" sx={{ fontSize: 14, color: "#475756", textAlign: { sm: "right" }, gridRow: { xs: 2, sm: 1 }, gridColumn: { xs: 1, sm: 2 }, overflowWrap: "anywhere" }}>{summary}</Box>
      <Box component="span" aria-hidden sx={{ fontSize: 21, color: "#007E77", gridColumn: { xs: 2, sm: 3 }, gridRow: 1 }}>{open ? "−" : "+"}</Box>
    </ButtonBase>
    <Box hidden={!open} id={`details-${id}`} aria-labelledby={`label-${id}`} sx={{ p: 2, borderTop: "1px solid #E1E7E6" }}>
      {open && children}
    </Box>
  </Box>;
}
