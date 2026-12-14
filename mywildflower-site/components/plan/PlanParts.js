// Pieces shared by the annual plan pages: the frame with its tabs, a small table editor for lists of lines,
// and the summary strip (students, money, ratios) that stays in view while a plan is edited.
import NextLink from "next/link";
import { Box, Chip, IconButton, MenuItem, TextField } from "@mui/material";
import { PageContainer, Stack, Typography, Button } from "@ui";
import { money, ratioColor, ratioLabel } from "@lib/plan";

/**
 * Planning (Matt, Dec 14 2026): the startup plan and the annual plans, one menu item with two tabs. `tab` is "profile"
 * for the startup plan; anything else is the annual plans (their list, one plan, and the side-by-side comparison).
 */
const INTRO = {
  profile: "Your school's first five years: the program and ages, size, hours, staff and pay, tuition and space you decide on during the Startup Journey, and what they add up to each year. You answer it a step at a time, and it stays the same unless you decide to reconsider something. Your first annual plan can be made from it.",
  plans: "Your enrollment, tuition, daily schedule, staffing and budget for a school year, worked out together. Use one part or all of them. Drafts are scenarios: copy one to try another idea, compare them, and send the one you choose to your board.",
};
export function PlanFrame({ schoolId, tab, title, children }) {
  const which = tab === "profile" ? "profile" : "plans";
  const tabs = [["profile", "Startup plan", `/school/${schoolId}/profile`], ["plans", "Annual plans and scenarios", `/school/${schoolId}/plan`]];
  return (
    <PageContainer title={title || (which === "profile" ? "Startup plan" : "Annual plans")}>
      <Stack spacing={3}>
        <Stack spacing={1}>
          <Typography variant="h2">Planning</Typography>
          <Typography variant="bodyRegular" lightened>{INTRO[which]}</Typography>
        </Stack>
        <Box sx={{ display: "flex", gap: 3, borderBottom: "1px solid #E5E5E5", overflowX: "auto" }}>
          {tabs.map(([k, label, href]) => (
            <Box key={k} component={NextLink} href={href}
              sx={{ pb: 1.25, whiteSpace: "nowrap", fontWeight: 600, fontSize: 15, textDecoration: "none", borderBottom: "2px solid",
                borderColor: which === k ? "#00A69C" : "transparent", color: which === k ? "#007E77" : "#6B6B6B" }}>
              {label}
            </Box>
          ))}
        </Box>
        {children}
      </Stack>
    </PageContainer>
  );
}

export const Panel = ({ title, intro, action, children }) => (
  <Box sx={{ bgcolor: "white", border: "1px solid #E5E5E5", borderRadius: 2, p: 2.5 }}>
    {title ? (
      <Box sx={{ display: "flex", alignItems: "baseline", mb: intro ? 0.5 : 1.5, gap: 2 }}>
        <Typography variant="bodyLarge" bold>{title}</Typography>
        {action ? <Box sx={{ ml: "auto" }}>{action}</Box> : null}
      </Box>
    ) : null}
    {intro ? <Box sx={{ mb: 1.5 }}><Typography variant="bodySmall" lightened>{intro}</Typography></Box> : null}
    {children}
  </Box>
);

/** A number input that keeps what the person typed until it is a number. */
export function Num({ label, value, onChange, disabled, prefix, suffix, width = 120, step }) {
  return (
    <TextField size="small" label={label} type="number" value={value ?? 0} disabled={disabled} sx={{ width }}
      inputProps={{ step: step ?? "any", min: 0 }}
      InputProps={{ startAdornment: prefix ? <Box component="span" sx={{ mr: 0.5, color: "#6B6B6B" }}>{prefix}</Box> : undefined,
        endAdornment: suffix ? <Box component="span" sx={{ ml: 0.5, color: "#6B6B6B" }}>{suffix}</Box> : undefined }}
      onChange={(e) => onChange(e.target.value === "" ? 0 : Number(e.target.value))} />
  );
}

/**
 * A list of rows to edit. columns: [{ key, label, type: "text" | "number" | "money" | "percent" | "time" | "date" | "month" | "select", options?, width?, pick? }].
 * pick(value) turns a select's choice into several fields at once (a person's id and name).
 */
export function Rows({ rows, columns, onChange, blank, addLabel = "Add a line", disabled }) {
  const set = (i, k, v) => onChange(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  return (
    <Stack spacing={1}>
      {rows.map((r, i) => (
        <Box key={i} sx={{ display: "flex", gap: 1, flexWrap: "wrap", alignItems: "center" }}>
          {columns.map((c) => {
            if (c.type === "select") {
              return (
                <TextField key={c.key} select size="small" label={c.label} value={r[c.key] ?? ""} disabled={disabled} sx={{ width: c.width || 200 }}
                  onChange={(e) => (c.pick ? onChange(rows.map((x, j) => (j === i ? { ...x, ...c.pick(e.target.value) } : x))) : set(i, c.key, e.target.value))}>
                  {c.options.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
                </TextField>
              );
            }
            if (c.type === "text" || c.type === "time" || c.type === "date" || c.type === "month") {
              const typed = c.type !== "text";
              return (
                <TextField key={c.key} size="small" label={c.label} type={c.type} value={r[c.key] ?? ""} disabled={disabled}
                  InputLabelProps={typed ? { shrink: true } : undefined}
                  sx={{ width: c.width || (c.type === "time" ? 130 : 220) }} onChange={(e) => set(i, c.key, e.target.value)} />
              );
            }
            return (
              <Num key={c.key} label={c.label} value={r[c.key]} disabled={disabled} width={c.width || 120}
                prefix={c.type === "money" ? "$" : undefined} suffix={c.type === "percent" ? "%" : undefined} onChange={(v) => set(i, c.key, v)} />
            );
          })}
          {disabled ? null : (
            <IconButton size="small" aria-label="Remove" onClick={() => onChange(rows.filter((_, j) => j !== i))}>×</IconButton>
          )}
        </Box>
      ))}
      {disabled ? null : (
        <Box>
          <Button small variant="text" onClick={() => onChange([...rows, { ...blank }])}><Typography variant="bodySmall" bold>+ {addLabel}</Typography></Button>
        </Box>
      )}
    </Stack>
  );
}

export function Summary({ s, saving }) {
  if (!s) return null;
  return (
    <Box sx={{ position: "sticky", top: 0, zIndex: 2, bgcolor: "#F7FAF9", border: "1px solid #E5E5E5", borderRadius: 2, px: 2.5, py: 1.5,
      display: "flex", flexWrap: "wrap", gap: 3, alignItems: "center" }}>
      <Fact label="Students" value={`${s.students}${s.seats ? ` of ${s.seats} seats` : ""}`} />
      <Fact label="Income" value={money(s.totalIncome)} />
      <Fact label="Expenses" value={money(s.totalExpenses)} />
      <Fact label="Net" value={money(s.net)} color={s.net < 0 ? "#C2410C" : "#007E77"} />
      <Chip size="small" color={ratioColor(s.ratios)} label={ratioLabel(s.ratios)} />
      <Box sx={{ ml: "auto" }}><Typography variant="bodySmall" lightened>{saving}</Typography></Box>
    </Box>
  );
}

const Fact = ({ label, value, color }) => (
  <Box>
    <Typography variant="bodyMini" lightened>{label}</Typography>
    <Typography variant="bodyRegular" bold style={{ color }}>{value}</Typography>
  </Box>
);
