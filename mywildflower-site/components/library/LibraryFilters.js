// The Library's filter row: document type, region and language. Each change applies to every list.
import { Stack, FormControl, InputLabel, Select, MenuItem, Checkbox, ListItemText } from "@mui/material";
import { useLibraryFilters, setLanguage, setRegions, setTypes } from "@lib/libraryFilters";

function Multi({ label, options, value, onChange, allLabel }) {
  return (
    <FormControl size="small" sx={{ minWidth: 170 }}>
      <InputLabel>{label}</InputLabel>
      <Select
        multiple
        label={label}
        value={value}
        onChange={(e) => onChange(typeof e.target.value === "string" ? e.target.value.split(",") : e.target.value)}
        renderValue={(v) =>
          !v.length ? allLabel : v.length === 1 ? options.find((o) => o.key === v[0])?.label || v[0] : `${v.length} chosen`
        }
        displayEmpty
      >
        {options.map((o) => (
          <MenuItem key={o.key} value={o.key} dense>
            <Checkbox size="small" checked={value.includes(o.key)} />
            <ListItemText primary={o.label} />
          </MenuItem>
        ))}
      </Select>
    </FormControl>
  );
}

export default function LibraryFilters({ ready = true }) {
  const f = useLibraryFilters(ready);
  if (!f.meta) return null;
  return (
    <Stack direction="row" spacing={1.5} flexWrap="wrap" useFlexGap>
      <Multi label="Type" allLabel="All types" options={f.meta.docTypes} value={f.types} onChange={setTypes} />
      <Multi label="Region" allLabel="All regions" options={f.meta.regions} value={f.regions} onChange={setRegions} />
      <FormControl size="small" sx={{ minWidth: 150 }}>
        <InputLabel>Language</InputLabel>
        <Select label="Language" value={f.language} onChange={(e) => setLanguage(e.target.value)}>
          {f.meta.languages.map((l) => (
            <MenuItem key={l.key} value={l.key} dense>
              {l.label}
            </MenuItem>
          ))}
        </Select>
      </FormControl>
    </Stack>
  );
}
