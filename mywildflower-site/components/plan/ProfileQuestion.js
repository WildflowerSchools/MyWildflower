// One question of the school profile (the founding answers from Wildflower's Budget Planning Exercises).
import { Box, Chip, MenuItem, TextField } from "@mui/material";
import { Stack, Typography } from "@ui";

// Where the answer stands in Field Guide: decided or ratified answers are settled; a change to one waits to be decided.
function FactChip({ fact }) {
  if (!fact) return null;
  if (fact.changed) return <Chip size="small" color="warning" variant="outlined" label="Changed, not decided yet" />;
  if (fact.status === "ratified") return <Chip size="small" color="primary" label="Ratified by the board" />;
  if (fact.status === "decided") return <Chip size="small" color="primary" variant="outlined" label="Decided" />;
  return null;
}

export default function Question({ q, value, onChange, fact }) {
  const label = (
    <Box sx={{ display: "flex", gap: 1, alignItems: "center", flexWrap: "wrap" }}>
      <Typography variant="bodyRegular" bold>{q.label}</Typography>
      <FactChip fact={fact} />
    </Box>
  );
  const help = q.help ? <Typography variant="bodySmall" lightened>{q.help}</Typography> : null;
  let field;
  if (q.type === "choice") {
    field = <TextField select size="small" value={value ?? ""} onChange={(e) => onChange(e.target.value)} sx={{ maxWidth: 480 }}>{q.options.map((o) => <MenuItem key={o} value={o}>{o}</MenuItem>)}</TextField>;
  } else if (q.type === "years") {
    const v = Array.isArray(value) ? value : [];
    field = (
      <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
        {[0, 1, 2, 3, 4, 5, 6].map((i) => (
          <TextField key={i} size="small" type="number" label={`Year ${i + 1}`} value={v[i] ?? ""} sx={{ width: 100 }}
            onChange={(e) => { const n = [...v]; n[i] = e.target.value === "" ? null : Number(e.target.value); onChange(n); }} />
        ))}
      </Box>
    );
  } else if (q.type === "table") {
    const rows = Array.isArray(value) ? value : [];
    const count = Math.max(q.rows || 3, rows.length);
    field = (
      <Stack spacing={1}>
        {Array.from({ length: count }).map((_, r) => (
          <Box key={r} sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
            {q.columns.map((c, ci) => (
              <TextField key={c} size="small" label={c} value={rows[r]?.[ci] ?? ""} sx={{ width: ci === 0 ? 220 : 150 }}
                onChange={(e) => { const n = Array.from({ length: count }, (_, i) => [...(rows[i] || [])]); n[r][ci] = e.target.value; onChange(n); }} />
            ))}
          </Box>
        ))}
      </Stack>
    );
  } else if (q.type === "longtext") {
    field = <TextField multiline minRows={2} size="small" fullWidth value={value ?? ""} onChange={(e) => onChange(e.target.value)} />;
  } else if (q.type === "date") {
    field = <TextField size="small" type="date" value={value ?? ""} onChange={(e) => onChange(e.target.value || null)} sx={{ width: 200 }} InputLabelProps={{ shrink: true }} />;
  } else if (q.type === "link") {
    field = <TextField size="small" type="url" placeholder="https://" value={value ?? ""} onChange={(e) => onChange(e.target.value)} sx={{ maxWidth: 480 }} fullWidth />;
  } else if (q.type === "text") {
    field = <TextField size="small" value={value ?? ""} onChange={(e) => onChange(e.target.value)} sx={{ maxWidth: 480 }} fullWidth />;
  } else {
    field = (
      <TextField size="small" type="number" value={value ?? ""} sx={{ width: 180 }}
        InputProps={{ startAdornment: q.type === "money" ? <Box component="span" sx={{ mr: 0.5 }}>$</Box> : undefined, endAdornment: q.type === "percent" ? <Box component="span" sx={{ ml: 0.5 }}>%</Box> : undefined }}
        onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))} />
    );
  }
  return <Stack spacing={0.75}>{label}{help}{field}</Stack>;
}

