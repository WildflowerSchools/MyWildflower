// One question of an in-app form, drawn by its type.
import { Box, Checkbox, FormControlLabel, IconButton, MenuItem, Radio, RadioGroup, TextField } from "@mui/material";
import { Stack, Typography, Button, Icon } from "@ui";

export default function FormField({ field: f, value, onChange }) {
  const label = `${f.label}${f.required ? " *" : ""}`;
  const head = (
    <Stack spacing={0.5}>
      <Typography variant="bodyRegular" bold>{label}</Typography>
      {f.help ? <Typography variant="bodySmall" lightened>{f.help}</Typography> : null}
    </Stack>
  );
  switch (f.type) {
    case "text": case "email":
      return <TextField label={label} helperText={f.help} type={f.type === "email" ? "email" : "text"} value={value || ""} onChange={(e) => onChange(e.target.value)} fullWidth />;
    case "long":
      return <TextField label={label} helperText={f.help} multiline minRows={3} value={value || ""} onChange={(e) => onChange(e.target.value)} fullWidth />;
    case "date":
      return <TextField label={label} helperText={f.help} type="date" InputLabelProps={{ shrink: true }} value={value || ""} onChange={(e) => onChange(e.target.value)} sx={{ maxWidth: 260 }} />;
    case "yesno":
      return (
        <Stack spacing={1}>{head}
          <RadioGroup row value={value || ""} onChange={(e) => onChange(e.target.value)}>
            <FormControlLabel value="yes" control={<Radio />} label="Yes" />
            <FormControlLabel value="no" control={<Radio />} label="No" />
          </RadioGroup>
        </Stack>
      );
    case "choice":
      return f.options.length > 3 ? (
        <TextField select label={label} value={value || ""} onChange={(e) => onChange(e.target.value)} fullWidth>
          {f.options.map((o) => <MenuItem key={o} value={o}>{o}</MenuItem>)}
        </TextField>
      ) : (
        <Stack spacing={1}>{head}
          <RadioGroup value={value || ""} onChange={(e) => onChange(e.target.value)}>
            {f.options.map((o) => <FormControlLabel key={o} value={o} control={<Radio />} label={o} />)}
          </RadioGroup>
        </Stack>
      );
    case "multi": {
      const v = value || [];
      return (
        <Stack spacing={1}>{head}
          <Box>
            {f.options.map((o) => (
              <FormControlLabel key={o} sx={{ display: "flex" }} label={o}
                control={<Checkbox checked={v.includes(o)} onChange={(e) => onChange(e.target.checked ? [...v, o] : v.filter((x) => x !== o))} />} />
            ))}
          </Box>
        </Stack>
      );
    }
    case "checklist": {
      const v = value || {};
      return (
        <Stack spacing={1}>{head}
          <Box component="table" sx={{ borderCollapse: "collapse", width: "100%", "& td, & th": { py: 0.75, px: 1, borderTop: "1px solid #EEE" } }}>
            <thead><tr><th />{f.columns.map((c) => <th key={c} style={{ width: 90 }}><Typography variant="bodySmall" lightened>{c}</Typography></th>)}</tr></thead>
            <tbody>
              {f.options.map((row) => (
                <tr key={row}>
                  <td><Typography variant="bodySmall">{row}</Typography></td>
                  {f.columns.map((c) => (
                    <td key={c} style={{ textAlign: "center" }}>
                      <Radio size="small" checked={v[row] === c} onChange={() => onChange({ ...v, [row]: c })} inputProps={{ "aria-label": `${row}: ${c}` }} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </Box>
        </Stack>
      );
    }
    case "people": {
      const v = value && value.length ? value : [{ name: "", email: "" }];
      const set = (i, k, x) => onChange(v.map((p, j) => (j === i ? { ...p, [k]: x } : p)));
      return (
        <Stack spacing={1}>{head}
          {v.map((p, i) => (
            <Stack key={i} direction="row" spacing={1} alignItems="center">
              <TextField size="small" label="Full name" value={p.name || ""} onChange={(e) => set(i, "name", e.target.value)} fullWidth />
              <TextField size="small" label="Email" value={p.email || ""} onChange={(e) => set(i, "email", e.target.value)} fullWidth />
              {v.length > 1 ? <IconButton size="small" aria-label="Remove" onClick={() => onChange(v.filter((_, j) => j !== i))}><Icon type="x" size="small" /></IconButton> : null}
            </Stack>
          ))}
          {v.length < 8 ? <Box><Button small variant="text" onClick={() => onChange([...v, { name: "", email: "" }])}><Typography variant="bodySmall">Add a person</Typography></Button></Box> : null}
        </Stack>
      );
    }
    default:
      return null;
  }
}
