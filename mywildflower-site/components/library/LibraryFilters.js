// The Library's filter row, laid out like Network's: "Filter by", then one outlined box per filter
// (stage, document type, region, language). Each change applies to every list.
// stage: show the Stage box (Start here and the map); it starts at the stage of the reader's school.
import { Stack, Select, MenuItem, Checkbox, ListItemText } from "@mui/material";
import { Typography, Input, Icon } from "@ui";
import { useLibraryFilters, setStage, setLanguage, setRegions, setTypes } from "@lib/libraryFilters";

const Chevron = (props) => <Icon type="expandMore" variant="lightened" style={{ top: "auto" }} {...props} />;

/** One filter box. Shows `placeholder` (lightened) while nothing narrower than "all" is chosen. */
function FilterBox({ name, multiple, options, value, onChange, placeholder, minWidth = 150 }) {
  const label = (k) => options.find((o) => o.key === k)?.label || k;
  const empty = multiple ? !value.length : !value;
  return (
    <Select
      multiple={multiple}
      displayEmpty
      value={value}
      onChange={(e) => {
        const v = e.target.value;
        onChange(multiple ? (typeof v === "string" ? v.split(",") : v) : v);
      }}
      variant="standard"
      input={<Input />}
      IconComponent={Chevron}
      inputProps={{ "aria-label": name }}
      MenuProps={{ sx: { maxHeight: 420 } }}
      sx={{ minWidth, "& .MuiSelect-select": { pr: "32px !important" } }}
      renderValue={(v) =>
        empty ? (
          <Typography variant="bodyRegular" lightened>
            {placeholder}
          </Typography>
        ) : multiple ? (
          v.length === 1 ? label(v[0]) : `${name}: ${v.length} chosen`
        ) : (
          label(v)
        )
      }
    >
      {!multiple ? (
        <MenuItem value="" dense>
          {placeholder}
        </MenuItem>
      ) : null}
      {options.map((o) =>
        multiple ? (
          <MenuItem key={o.key} value={o.key} dense>
            <Checkbox size="small" checked={value.includes(o.key)} sx={{ p: 0.5, mr: 1 }} />
            <ListItemText primary={o.label} />
          </MenuItem>
        ) : (
          <MenuItem key={o.key} value={o.key} dense>
            {o.label}
          </MenuItem>
        )
      )}
    </Select>
  );
}

export default function LibraryFilters({ ready = true, stage = false }) {
  const f = useLibraryFilters(ready);
  if (!f.meta) return null;
  const stages = f.meta.stages.map((s) => ({
    key: s.key,
    label: s.key === f.schoolStage ? `${s.name} (your school)` : s.name,
  }));
  return (
    <Stack direction="row" spacing={1.5} alignItems="center" flexWrap="wrap" useFlexGap>
      <Typography variant="bodyRegular" lightened sx={{ mr: 0.5 }}>
        Filter by
      </Typography>
      {stage ? (
        <FilterBox name="Stage" options={stages} value={f.stage} onChange={setStage} placeholder="All stages" minWidth={170} />
      ) : null}
      <FilterBox name="Type" multiple options={f.meta.docTypes} value={f.types} onChange={setTypes} placeholder="Type" />
      <FilterBox name="Region" multiple options={f.meta.regions} value={f.regions} onChange={setRegions} placeholder="Region" />
      <FilterBox
        name="Language"
        options={f.meta.languages.filter((l) => l.key !== "all")}
        value={f.language === "all" ? "" : f.language}
        onChange={(v) => setLanguage(v || "all")}
        placeholder="Any language"
      />
    </Stack>
  );
}
