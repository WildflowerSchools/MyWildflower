// These controls edit the local working plan. Only the parent can set a plan as main.
import { useId, useState } from "react";
import { Box, Button, Checkbox, FormControlLabel, Stack, TextField, Typography } from "@mui/material";
import { Action, Amount, Note } from "./AssumptionsFields";
import { Panel } from "./PlanParts";
import { PlanSection } from "./PlanSection";

const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
const calendars = [[36, "Sep–May · 36 weeks"], [40, "Sep–Jun · 40 weeks"], [44, "Aug–Jun · 44 weeks"], [48, "Year-round · 48 weeks"]];
const schedules = [
  ["11111", "5 full days"], ["1111h", "4 full + 1 half day"], ["111hh", "3 full + 2 half days"],
  ["11hhh", "2 full + 3 half days"], ["1hhhh", "1 full + 4 half days"], ["hhhhh", "5 half days"],
  ["11110", "4 full days"], ["11100", "3 full days"],
];
const years = [0, 1, 2, 3, 4];
const grid = { display: "grid", gap: 1.5, gridTemplateColumns: { xs: "minmax(0,1fr)", md: "minmax(0,1.3fr) minmax(8rem,.7fr) minmax(0,1fr)" } };
const bar = { display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 0.5 };
const rule = "1px solid #E1E9E8";
const replace = (rooms, room, changes) => rooms.map(r => r.id === room.id ? { ...r, ...changes } : r);
const yearLabel = (start) => start + "–" + String(start + 1).slice(2);

function Field({ label, context, value, options, onChange, disabled, maxLength }) {
  const id = useId();
  return <Box sx={{ minWidth: 0 }}>
    <Typography component="label" variant="body2" htmlFor={id} sx={{ display: "block", mb: 0.5, fontWeight: 500 }}>{label}</Typography>
    <TextField id={id} fullWidth size="small" value={value} disabled={disabled} select={!!options}
      SelectProps={{ native: true }} inputProps={{ maxLength, "aria-label": context ? context + " · " + label : label }}
      onChange={event => onChange(event.target.value)}>
      {options?.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
    </TextField>
  </Box>;
}

function Room({ room, path, bands, update, disabled, index, count, move, shelve }) {
  const [details, setDetails] = useState(false);
  const id = useId();
  const common = { context: room.name, disabled };
  const code = room.days.map(d => d === 0.5 ? "h" : d).join("");
  const custom = !schedules.some(([k]) => code === k);
  const full = room.days.filter(d => d === 1).length;
  const half = room.days.filter(d => d === 0.5).length;
  const yearly = room.weeks === 48;
  const setBand = band => {
    if (band === room.band) return;
    if ((room.ratio || Object.keys(room.cells).length) &&
      !window.confirm("Keep the earlier age entries for review and start a new mix? Check the staffing ratio for the new age group.")) return;
    const savedRatios = { ...room.savedRatios, [bands.indexOf(room.band)]: room.ratio };
    update({ band, savedRatios, ratio: savedRatios[bands.indexOf(band)] ?? 0 });
  };
  return <Box component="section" aria-label={room.name} sx={{ borderTop: rule, pt: 1, minWidth: 0 }}>
    <Box sx={{ ...bar, mb: 1 }}>
      <Typography component="h3" variant="subtitle1" sx={{ fontWeight: 600, overflowWrap: "anywhere" }}>{room.name}</Typography>
      <Action aria-expanded={details} aria-controls={id} onClick={() => setDetails(!details)}>{details ? "Hide details" : "Edit weekdays and staffing"}</Action>
    </Box>
    <Box sx={grid}>
      <Field {...common} label="Montessori age group" value={room.band} options={bands.map(option => [option, option])} onChange={setBand} />
      <Amount {...common} label="Planned places" value={room.seats} min={1} max={Math.max(120, room.seats)} whole onChange={seats => update({ seats })} />
      <Field {...common} label="Weekly schedule" value={custom ? "custom" : code}
        options={[...schedules, ["custom", custom ? "Custom weekdays" : "Choose each day…"]]}
        onChange={key => key === "custom" ? setDetails(true) : update({ days: [...key].map(d => d === "h" ? 0.5 : Number(d)) })} />
    </Box>
    <Box hidden={!details} id={id} sx={{ bgcolor: "#F4F8F7", borderRadius: 1.5, p: 1.5, mt: 1.5 }}>
      <Stack spacing={1.5}>
        <Box sx={{ ...grid, gridTemplateColumns: { xs: "repeat(2,minmax(0,1fr))", md: "repeat(5,minmax(0,1fr))" } }}>
          {weekdays.map((label, i) => <Field {...common} key={label} label={label} value={room.days[i]}
            options={[[1, "Full"], [0.5, "Half"], [0, "Closed"]]}
            onChange={value => update({ days: room.days.map((d, j) => j === i ? Number(value) : d) })} />)}
        </Box>
        <Box sx={grid}>
          <Field {...common} label="Classroom name" maxLength={120} value={room.name} onChange={name => update({ name })} />
          <Amount {...common} label="Full day hours" value={room.fullHours} min={0.25} max={24} onChange={fullHours => update({ fullHours })} />
          <Amount {...common} label="Half day hours" value={room.halfHours} min={0.25} max={24} onChange={halfHours => update({ halfHours })} />
        </Box>
        <Box sx={{ ...bar, justifyContent: "flex-start", gap: 1.5 }}>
          <Amount {...common} label="Children per adult" value={room.ratio || ""} min={1} max={50} whole
            onChange={ratio => update({ ratio })} onClear={() => update({ ratio: 0 })} />
          <Box sx={{ flex: "1 1 13rem" }}>
            <Note warning={!room.ratio}>{room.ratio ? "Confirm the ratio and group size with your licensor." :
              "Check local ratios for this age group. Until then, the plan estimates one adult per occupied classroom."}</Note>
          </Box>
        </Box>
        <Box sx={bar}>
          <Note warning={!full && !half}>{full + half} teaching days · {full} full, {half} half · {path?.hours ?? "…"} hours a week</Note>
          {count > 1 && <Box>
            {index > 0 && <Action disabled={disabled} onClick={() => move(-1)}>Move up</Action>}
            {index < count - 1 && <Action disabled={disabled} onClick={() => move(1)}>Move down</Action>}
            <Action disabled={disabled} onClick={shelve}>Set aside</Action>
          </Box>}
        </Box>
      </Stack>
    </Box>
    <Box sx={{ display: "flex", flexWrap: "wrap", mt: 0.5 }}>
      {[["early", "Early drop-off"], ["aftercare", "Aftercare"], ["summer", "Summer program"]].map(([key, title]) => {
        const unavailable = key === "summer" && yearly;
        return <FormControlLabel key={key} sx={{ "& .MuiTypography-root": { fontSize: 14 } }}
          control={<Checkbox size="small" checked={!unavailable && room[key]} disabled={disabled || unavailable}
            inputProps={{ "aria-label": room.name + " · " + title + (unavailable ? " unavailable for year-round school" : "") }}
            onChange={e => update(key === "summer" ? { summer: e.target.checked, summerSaved: false } : { [key]: e.target.checked })} />}
          label={title + (unavailable ? " · year-round" : "")} />;
      })}
    </Box>
  </Box>;
}

export function VisionRooms({ vision, paths, onChange, disabled }) {
  const { rooms, shelved = [] } = vision;
  const weeks = rooms.every(r => r.weeks === rooms[0].weeks) ? rooms[0].weeks : "";
  const bands = paths[0]?.bands ?? [];
  const setWeeks = value => onChange({ rooms: rooms.map(r => {
    const choice = r.summer || r.summerSaved;
    return { ...r, weeks: Number(value), summer: value !== "48" && choice, summerSaved: value === "48" && choice };
  }) });
  function add() {
    let i = 1;
    while ([...rooms, ...shelved].some(r => r.name === "Classroom " + i)) i++;
    const room = { id: crypto.randomUUID(), name: "Classroom " + i, band: bands[2], seats: 12,
      tuition: 0, tuitionOverride: false, ratio: 0, fill: 92, fullHours: 6.5, halfHours: 3.5, days: [1, 1, 1, 1, 1],
      weeks: weeks || rooms[0].weeks, early: false, aftercare: false, summer: false, summerSaved: false, pattern: "all", cells: {} };
    onChange({ rooms: [...rooms, room] });
  }
  return <Panel title="Let’s start with your vision">
    <Stack spacing={1.5} sx={{ minWidth: 0 }}>
      <Box sx={grid}>
        <Field label="Target neighborhood" value={vision.neighborhood} maxLength={300} onChange={neighborhood => onChange({ neighborhood })} disabled={disabled} />
        <Amount label="First plan year" whole value={vision.firstYear} min={2001} max={2095} onChange={firstYear => onChange({ firstYear })} disabled={disabled} />
        <Field label="School year" value={weeks} options={weeks ? calendars : [["", "Varies by room"], ...calendars]}
          onChange={value => value && setWeeks(value)} disabled={disabled} />
      </Box>
      {rooms.map((room, index) => <Room key={room.id} room={room} index={index} count={rooms.length}
        path={paths.find(path => path.id === room.id)} bands={bands} disabled={disabled}
        update={changes => onChange({ rooms: replace(rooms, room, changes) })}
        move={step => {
          const reordered = [...rooms];
          reordered.splice(index, 1);
          reordered.splice(index + step, 0, room);
          onChange({ rooms: reordered });
        }}
        shelve={() => {
          if (window.confirm("Remove this classroom from the projections? You can restore its details and enrollment here."))
            onChange({ rooms: rooms.filter(r => r.id !== room.id), shelved: [...shelved, room] });
        }} />)}
      <Box sx={{ ...bar, justifyContent: "flex-start" }}>
        {rooms.length + shelved.length < 20 && <Action disabled={disabled || !bands.length} onClick={add}>+ Add a classroom</Action>}
        {shelved.map(r => <Action key={r.id} disabled={disabled} onClick={() => onChange({
          rooms: [...rooms, r], shelved: shelved.filter(other => other.id !== r.id),
        })}>Restore {r.name}</Action>)}
      </Box>
    </Stack>
  </Panel>;
}

function Count({ label, value, disabled, entered, focus, change }) {
  const [typing, setTyping] = useState(null);
  const shown = typing ?? String(value);
  const valid = /^\d+$/.test(shown) && Number(shown) <= 10000;
  return <Box component="input" type="text" inputMode="numeric" value={shown} disabled={disabled}
    aria-label={label + (entered ? ", entered" : ", estimate")} aria-invalid={!valid} autoComplete="off"
    onFocus={event => {
      focus();
      event.currentTarget.select();
      event.currentTarget.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    }}
    onChange={event => {
      const text = event.target.value;
      setTyping(text);
      if (/^\d+$/.test(text) && Number(text) <= 10000) change(Number(text));
    }}
    onBlur={() => setTyping(null)}
    onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); } }}
    sx={{
      width: "100%", minWidth: "3.8rem", maxWidth: "6rem", boxSizing: "border-box",
      fontSize: 16, textAlign: "center", height: 38, color: "#123E3B", borderRadius: 1,
      border: "1px solid", borderColor: !valid ? "#B34910" : entered ? "#448D82" : "#D9E2E1",
      bgcolor: !valid ? "#FFF1E9" : entered ? "#E6F5F2" : "white", fontWeight: entered ? 650 : 400,
      ":focus-visible": { outline: "2px solid #006862" },
    }} />;
}

function Worksheet({ room, path, firstYear, update, disabled }) {
  const [selected, setSelected] = useState(null);
  const [editDate, setEditDate] = useState(false);
  const { keys, levels, estimates, students, counts, checks } = path;
  const grade = levels[0].startsWith("Grade");
  const locked = keys.flatMap(row => row.slice(0, 4)).filter(key => room.cells[key] != null);
  const imported = (room.imported || []).some(key => keys.flat().includes(key));
  function editCells(clear, patch) {
    const cells = { ...room.cells };
    clear.forEach(key => delete cells[key]);
    update({ cells, imported: room.imported?.filter(key => !clear.includes(key)), ...patch });
  }
  function choose(pattern) {
    if (locked.length && !window.confirm(room.name + " · Years 1–4 would change from " + students.slice(0, 4).join(" → ") +
       " to " + path.presets[pattern].join(" → ") + " children. Replace " + locked.length + " entered " +
       (locked.length === 1 ? "count" : "counts") + "? Year 5 and the other classrooms stay the same.")) return;
    editCells(locked, { pattern });
  }
  const active = selected && keys[selected.level]?.[selected.year] === selected.key ? selected : null;
  const asOf = room.cutoff ?? path.cutoff;
  const monthDay = new Date("2001-" + asOf + "T00:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return <Stack spacing={1} sx={{ minWidth: 0, borderTop: rule, pt: 1.5 }}>
    <Box sx={bar}>
      <Typography component="h4" variant="subtitle1" sx={{ fontWeight: 600, overflowWrap: "anywhere" }}>{room.name} · {room.seats} planned places</Typography>
      <Box>
        {[["all", grade ? "All grades" : "All ages"], ["young", grade ? "Lowest grade first" : "Youngest first"]].map(([key, text]) => {
          const pressed = room.pattern === key && !locked.length;
          return <Button key={key} size="small" disabled={disabled} aria-pressed={pressed} onClick={() => choose(key)}
            sx={{ fontWeight: 600, color: "#006862", bgcolor: pressed ? "#E2F3F0" : "white", textTransform: "none" }}>{text}</Button>;
        })}
      </Box>
    </Box>
    <Box role="region" tabIndex={0} aria-label={room.name + " enrollment by year"}
      sx={{ maxWidth: "100%", overflowX: "auto", scrollPaddingInlineStart: "7rem", scrollPaddingInlineEnd: 8 }}>
      <Box component="table" sx={{ width: "100%", minWidth: "31rem", borderSpacing: 0, textAlign: "center", fontSize: 14,
        "& th, & td": { p: 0.5 }, "& th:first-child": { position: "sticky", left: 0, zIndex: 1, textAlign: "left", width: "6.5rem", bgcolor: "white" },
        "& tbody th": { fontWeight: 500 }, "& tfoot th, & tfoot td": { fontWeight: 650, borderTop: rule, pt: 1 },
      }}>
        <thead><tr><th scope="col">{grade ? "Grade" : "Age"} on {monthDay}</th>
          {years.map(y => <th key={y} scope="col">Year {y + 1}
            <Box sx={{ fontSize: 12, fontWeight: 400, color: "#52625F", whiteSpace: "nowrap" }}>{yearLabel(firstYear + y)}</Box>
          </th>)}
        </tr></thead>
        <tbody>{levels.map((level, k) => <tr key={level}>
          <th scope="row">{level}</th>
          {keys[k].map((key, y) => <td key={key}>
            <Count label={room.name + ", " + level + ", Year " + (y + 1) + ", " + yearLabel(firstYear + y) + ", children"}
              value={room.cells[key] ?? counts[k][y]} entered={room.cells[key] != null} disabled={disabled}
              focus={() => setSelected({ level: k, year: y, key })}
              change={value => editCells([key], { cells: { ...room.cells, [key]: value } })} />
          </td>)}
        </tr>)}</tbody>
        <tfoot><tr><th scope="row">Children</th>{students.map((n, i) =>
          <Box component="td" key={i} sx={{ color: n > room.seats ? "#8A390A" : "#154E47" }}>{n}</Box>)}
        </tr></tfoot>
      </Box>
    </Box>
    <Box sx={bar}>
      {active && room.cells[active.key] != null ?
        <Action disabled={disabled} onClick={() => editCells([active.key])}>
          Restore estimate · {levels[active.level]}, Year {active.year + 1} ({estimates[active.level][active.year]})
        </Action> : <Note>Enter whole numbers, including zero. Shaded cells keep your entries.</Note>}
      <Action aria-expanded={editDate} onClick={() => setEditDate(!editDate)}>{editDate ? "Done" : "Edit cutoff"}</Action>
    </Box>
    {editDate && <Box sx={{ ...bar, justifyContent: "flex-start" }}>
      <TextField size="small" type="date" label="Annual cutoff" value={firstYear + "-" + asOf}
        disabled={disabled} inputProps={{ min: firstYear + "-01-01", max: firstYear + "-12-31" }}
        onChange={event => {
          const date = event.target.value;
          if (date && event.target.validity.valid && date.slice(5) !== "02-29") update({ cutoff: date.slice(5) });
        }} />
      {room.cutoff && <Action disabled={disabled} onClick={() => update({ cutoff: undefined })}>Use term start</Action>}
    </Box>}
    {imported && <Note>Earlier totals are spread across levels. Adjust the age mix to match your school.</Note>}
    {checks.map(text => <Note key={text} warning>{text}</Note>)}
  </Stack>;
}

export function Enrollment({ vision, paths, plan, onChange, disabled, openSection, onSection }) {
  const { rooms, firstYear } = vision;
  const first = plan.years[0].students;
  const last = plan.years[4].students;
  const summary = first + " in Year 1 → " + last + " in Year 5";
  return <PlanSection id="enrollment" title="Enrollment" summary={summary} openSection={openSection} onSection={onSection}>
    <Stack spacing={1.5} sx={{ minWidth: 0 }}>
      <Typography component="h3" variant="subtitle1" sx={{ fontWeight: 600 }}>Which ages will you welcome each year?</Typography>
      {rooms.map(room => {
        const path = paths.find(p => p.id === room.id && p.band === room.band);
        if (!path || path.firstYear !== firstYear) return <Note key={room.id}>Updating {room.name}…</Note>;
        return <Worksheet key={room.id} room={room} path={path} firstYear={firstYear}
          disabled={disabled} update={patch => onChange({ rooms: replace(rooms, room, patch) })} />;
      })}
      {rooms.length > 1 && <Note>School totals · {plan.years.map(y => y.students).join(" → ")} children</Note>}
    </Stack>
  </PlanSection>;
}
