import { useState } from "react";
import { Box, Stack, TextField, Typography } from "@mui/material";
import { Action, Amount, DataTable, Details, Fields, Growth, Note, dollars, format, inputs } from "./AssumptionsFields";

// Keep the original, unscaled annual amount available when a teacher fixes a room's price.
function setPrice(room, tuition) {
  return { tuition, tuitionOverride: true, tuitionBase: room.tuitionBase ?? (!room.tuitionOverride && room.tuition ? room.tuition : undefined) };
}

function RoomPrice({ room, path, first, last, change, disabled, charter }) {
  const [proposal, setProposal] = useState(null);
  const yearKeys = path?.keys?.map(row => row[4]) || [];
  const manual = yearKeys.some(key => room.cells[key] != null);
  const count = path?.students?.[4];
  const occupied = room.seats && count != null ? Math.round(count / room.seats * 10000) / 100 : null;
  const amount = room.tuitionOverride ? room.tuition : first ?? room.tuition;
  const base = room.tuitionBase ?? room.tuition;
  const apply = fill => {
    change({ fill, cells: Object.fromEntries(Object.entries(room.cells).filter(([key]) => !yearKeys.includes(key))),
      imported: room.imported?.filter(key => !yearKeys.includes(key)) });
    setProposal(null);
  };
  return <Stack spacing={1.25}>
    <Typography sx={{ fontWeight: 600, overflowWrap: "anywhere" }}>{room.name} · {room.band}</Typography>
    <Fields>
      <Amount context={room.name} label="Year 5 fill target (%)" value={manual ? proposal ?? occupied : room.fill}
        disabled={disabled || !path} max={100} onChange={manual ? setProposal : fill => change({ fill })} />
      <Box>
        <strong>{format(count)} of {room.seats} places</strong>
        <Note>{manual ? "Set in Enrollment" : "Rounded to whole children across rooms"}</Note>
      </Box>
    </Fields>
    {manual && !disabled && <Box sx={{ bgcolor: "#F3FAF9", p: 1.5, borderRadius: 1 }}>
      <Note>Using {proposal ?? room.fill}% would replace {room.name}’s Year 5 entries with about {Math.round(room.seats * (proposal ?? room.fill) / 100)} children spread across levels. Your entries for Years 1–4 stay in place. Suggested counts may change.</Note>
      <Action onClick={() => apply(proposal ?? room.fill)}>{proposal == null ? "Restore the fill estimate" : "Replace Year 5 entries"}</Action>
      {proposal != null && <Action onClick={() => setProposal(null)}>Keep entries</Action>}
    </Box>}
    {!charter && <>
      <Fields>
        <Amount context={room.name} label="Year 1 full tuition per child ($/year)" value={amount}
          disabled={disabled} max={1000000} onChange={v => change(setPrice(room, v))} />
        <Box>
          <strong>{dollars(last)} in Year 5</strong>
          <Note>{room.tuitionOverride ? "Fixed Year 1 price" : "Linked to hours"} · {format(path?.hours)} hours/week · {room.weeks} weeks</Note>
        </Box>
      </Fields>
      {room.tuitionOverride && <Box>
        <Note>Review this price if the schedule or neighborhood changes. The linked estimate scales {dollars(base)} for 32.5 hours a week over 36 weeks.</Note>
        <Action disabled={disabled} onClick={() => change({ tuition: base, tuitionOverride: false })}>Use the schedule estimate</Action>
      </Box>}
    </>}
  </Stack>;
}

function Comparables({ vision, onChange, onSection, disabled, changeRoom }) {
  const { comparables, rooms, neighborhood } = vision;
  const rates = comparables.filter(n => n > 0).sort((a, b) => a - b);
  const mid = Math.floor(rates.length / 2);
  const median = rates.length >= 3 ? (rates[mid] + rates[rates.length - 1 - mid]) / 2 : null;
  const update = (i, value) => {
    const next = Array.from({ length: Math.max(i + 1, comparables.length) }, (_, index) => index === i ? value : comparables[index] ?? 0);
    onChange({ comparables: next });
  };
  return <Details title="Local tuition and nearby families" summary={rates.length ? `${dollars(rates[0])} – ${dollars(rates.at(-1))}` : "Add your research"}>
    <TextField label="Neighborhood or travel area" size="small" fullWidth disabled={disabled} value={neighborhood} inputProps={{ maxLength: 300 }}
      onChange={e => onChange({ neighborhood: e.target.value })} />
    <Note>Compare three to five current annual prices for similar ages, hours and weeks in this area. Include required fees once. Leave out optional care. Use each program once.</Note>
    <Fields>
      {Array.from({ length: Math.max(5, comparables.length) }, (_, i) =>
        <Amount key={i} label={`Program ${i + 1} ($/year)`} value={comparables[i] || ""} disabled={disabled}
          onChange={value => update(i, value)} onClear={() => update(i, 0)} />)}
    </Fields>
    {median != null && <Box>
      <Note>Median of {rates.length} programs · {dollars(median)}. Use only for a matching schedule. Choosing a room replaces its Year 1 price.</Note>
      {rooms.map((room, i) => <Action key={room.id} disabled={disabled} onClick={() => changeRoom(i, setPrice(room, median))}>
        Use {dollars(median)} for {room.name}
      </Action>)}
    </Box>}
    <Note>Check dates and sources before using these prices. Ask nearby families about travel time and affordability. Clear duplicate or unrelated prices here to leave them out of the median.</Note>
    <Action onClick={() => onSection("journey")}>Review nearby programs in School details</Action>
  </Details>;
}

function TuitionMix(props) {
  const { vision: v, last, charter, onSection, answers } = props;
  const field = inputs(props);
  const remaining = 100 - v.mixModerate - v.mixReduced - v.mixVoucher;
  return <Details title={charter ? "Charter funding" : "Tuition levels and public funding"} summary={`${dollars(last.publicFunding)} in Year 5 public funding`}>
    {charter ? <>
      <Note>Check which grades qualify for each source of per-pupil funding.</Note>
      <Action onClick={() => onSection("journey")}>Review charter funding in School details</Action>
      {Array.isArray(answers.charterRates) && <DataTable title="Charter rates" labels={["Source", "Annual rate per pupil"]}
        rows={answers.charterRates.filter(r => r?.[0]).map(r => [String(r[0]), dollars(Number(r[1]))])} />}
    </> : <>
      <Typography sx={{ fontWeight: 600 }}>Which families do you hope to reach?</Typography>
      <Note>Estimate each group’s share of enrollment. The remaining {format(Math.max(0, remaining))}% pays full tuition. Each child belongs to one group.</Note>
      <Fields>
        {field("mixReduced", "Supported places (%)", { max: 100 })}
        {field("reducedDiscount", "Supported discount (%)", { max: 100 })}
        {field("mixModerate", "Middle-rate places (%)", { max: 100 })}
        {field("moderateDiscount", "Middle discount (%)", { max: 100 })}
        {field("mixVoucher", "Voucher places (%)", { max: 100 })}
        {field("subsidyPerStudent", "Public award per voucher ($/year)")}
      </Fields>
      {remaining < 0 && <Note warning>These shares exceed enrollment by {format(-remaining)} percentage points. Reduce one of the groups.</Note>}
      <Note>Voucher families pay no tuition here. Check eligibility and the award before relying on public funds.</Note>
    </>}
    <Note>Year 5 · {dollars(last.tuition)} from families and {dollars(last.publicFunding)} from public programs. {last.students ? `${dollars((last.tuition + last.publicFunding) / last.students)} per enrolled child.` : "No enrollment yet."}</Note>
    <Action onClick={() => onSection("cash")}>Review monthly payments and the public funding delay</Action>
  </Details>;
}

function Places({ vision, paths, plan, charter }) {
  const [page, setPage] = useState(0);
  const count = vision.rooms.reduce((n, room) => n + room.seats, 0);
  const start = Math.min(page, Math.max(0, Math.ceil(count / 12) - 1)) * 12;
  const years = plan.years.slice(0, 3);
  const rows = [];
  let offset = 0;
  vision.rooms.forEach(room => {
    const i = paths.findIndex(p => p.id === room.id);
    const path = paths[i];
    for (let seat = Math.max(0, start - offset); seat < Math.min(room.seats, start + 12 - offset); seat++) {
      rows.push([`${room.name} · ${seat + 1}`, ...years.map((year, y) =>
        seat >= (path?.students[y] ?? 0) ? "—" : charter ? "Filled" : dollars(year.fullTuition?.[i]))]);
    }
    offset += room.seats;
  });
  return <Details title="Places and payments" summary="Years 1–3">
    <Note>Each row is a planned place. A dash means open. {charter ? "" : "Full prices appear before aid. Discounts and awards are projected for the school as a whole."}</Note>
    <DataTable title="Projected places" labels={["Place", ...years.map(y => y.label)]} rows={rows} />
    {count > 12 && <Box>
      <Action disabled={!start} onClick={() => setPage(start / 12 - 1)}>Previous</Action>
      {start + 1}–{start + rows.length} of {count}
      <Action disabled={start + rows.length >= count} onClick={() => setPage(start / 12 + 1)}>Next</Action>
    </Box>}
    <DataTable title="Annual school payments after aid" labels={["Annual total", "Families", "Public"]}
      rows={years.map(y => [y.label, dollars(y.tuition), dollars(y.publicFunding)])} />
  </Details>;
}

export function Tuition(props) {
  const { vision, onChange, paths, first, last, disabled, charter } = props;
  const changeRoom = (i, edits) => onChange({ rooms: vision.rooms.map((r, index) => index === i ? { ...r, ...edits } : r) });
  return <Stack spacing={2}>
    {vision.rooms.map((room, i) => {
      // A server preview can still describe the former room order or a different first year.
      const index = paths.findIndex(p => p.id === room.id && p.band === room.band && p.keys[0][0].includes(":" + vision.firstYear + ":"));
      return <RoomPrice key={room.id} room={room} path={paths[index]} first={first.fullTuition?.[index]} last={last.fullTuition?.[index]}
        change={edits => changeRoom(i, edits)} disabled={disabled} charter={charter} />;
    })}
    {!charter && <Growth {...props} name="tuitionGrowth" label="tuition" />}
    <Box>
      {!charter && <Comparables {...props} changeRoom={changeRoom} />}
      <TuitionMix {...props} />
      <Places {...props} />
    </Box>
  </Stack>;
}
