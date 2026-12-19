import { useId, useState } from "react";
import { Box, Button, Stack, TextField, Typography } from "@mui/material";

const currency = new Intl.NumberFormat("en-US", {
  style: "currency", currency: "USD", trailingZeroDisplay: "stripIfInteger",
});
export const dollars = (amount) => Number.isFinite(amount) ? currency.format(amount) : "—";
export const format = (number) => Number.isFinite(number) ? number.toLocaleString("en-US", { maximumFractionDigits: 2 }) : "—";

export function Fields({ children }) {
  return <Box sx={{ display: "grid", gridTemplateColumns: { xs: "minmax(0,1fr)", sm: "repeat(2,minmax(0,1fr))" }, gap: 1.75, alignItems: "end" }}>{children}</Box>;
}

export function Note({ children, warning }) {
  return <Typography variant="body2" sx={{ color: warning ? "#8A390A" : "#525E5D", overflowWrap: "anywhere" }}>{children}</Typography>;
}

export function Action({ children, ...props }) {
  return <Button type="button" sx={{ alignSelf: "flex-start", color: "#006862", textTransform: "none", fontWeight: 600, textAlign: "left" }} {...props}>{children}</Button>;
}

// Details stay in the current section, with their own keyboard and focus behavior.
export function Details({ title, summary, children }) {
  return <Box component="details" sx={{ borderTop: "1px solid #E5E5E5", minWidth: 0,
    "& > summary": { cursor: "pointer", color: "#006862", fontSize: 15, fontWeight: 600, py: 1.25, overflowWrap: "anywhere" } }}>
    <summary>{title}{summary && <Box component="span" sx={{ ml: 1, color: "#525E5D", fontWeight: 400, fontSize: 14 }}>{summary}</Box>}</summary>
    <Stack spacing={1.5} sx={{ pb: 2 }}>{children}</Stack>
  </Box>;
}

export function Amount({ label, value, onChange, min = 0, max = 100000000, whole = false, disabled, onClear, hint, context }) {
  const id = useId();
  // Keep a partial decimal or an empty field locally while the teacher types.
  // Only validated numbers, including an explicit zero, enter the working plan.
  const [editing, setEditing] = useState(null);
  const shown = editing ?? value ?? "";
  const numeric = Number(shown);
  const invalid = shown !== "" && (!Number.isFinite(numeric) || numeric < min || numeric > max || (whole && !Number.isInteger(numeric)));
  const range = max == null ? `${min} or more` : `${min} to ${max}`;
  return <Box sx={{ minWidth: 0 }}>
    <Typography variant="body2" component="label" htmlFor={id} sx={{ display: "block", mb: 0.5, fontWeight: 500, overflowWrap: "anywhere" }}>{label}</Typography>
    <TextField id={id} fullWidth size="small" type="number" value={shown} disabled={disabled}
      inputProps={{ min, max, step: whole ? 1 : "any", inputMode: whole ? "numeric" : "decimal", "aria-label": context ? `${context} · ${label}` : label }}
      error={invalid} helperText={invalid ? `Enter ${whole ? "a whole number" : "a number"} (${range}).` : hint}
      onBlur={() => setEditing(null)}
      onChange={event => {
        const raw = event.target.value;
        setEditing(raw);
        if (raw === "") { onClear?.(); return; }
        const n = event.target.valueAsNumber;
        if (Number.isFinite(n) && event.target.validity.valid) onChange(n);
      }} />
  </Box>;
}

// Bind the common scalar fields to the same draft as the rest of Planning.
export function inputs({ vision, onChange, disabled }) {
  return function field(key, label, options) {
    return <Amount label={label} value={vision[key]} onChange={value => onChange({ [key]: value })} disabled={disabled} {...options} />;
  };
}

export function DataTable({ title, labels, rows }) {
  return <Box sx={{ overflowX: "auto", maxWidth: "100%" }} tabIndex={0} role="region" aria-label={title}>
    <Box component="table" sx={{
      width: "100%", borderCollapse: "collapse", fontSize: 14, fontVariantNumeric: "tabular-nums",
      "& th, & td": { borderBottom: "1px solid #E5E5E5", py: 1, px: 0.75, textAlign: "right", whiteSpace: "nowrap" },
      "& tr > :first-child": { textAlign: "left", whiteSpace: "normal", overflowWrap: "anywhere" }, "& tbody th": { fontWeight: 500 },
    }}>
      <thead><tr>{labels.map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>{rows.map(([heading, ...cells], i) => <tr key={i}>
        <th scope="row">{heading}</th>{cells.map((cell, j) => <td key={j}>{cell}</td>)}
      </tr>)}</tbody>
    </Box>
  </Box>;
}

export function Growth({ name, label, vision, onChange, disabled }) {
  return <Fields>
    <Amount label={`Annual ${label} increase (%)`} value={vision[name]} min={-100} max={100} disabled={disabled} onChange={n => onChange({ [name]: n })} />
    {vision[name] !== 3 && <Action disabled={disabled} onClick={() => onChange({ [name]: 3 })}>Restore 3% {label} growth</Action>}
  </Fields>;
}
