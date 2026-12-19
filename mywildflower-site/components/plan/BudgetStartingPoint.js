// A ratified budget is evidence. Teachers choose whether to use each matching
// projection. Never infer ages for a signed child or change a family agreement.
import { Link, Stack } from "@mui/material";
import { money } from "@lib/plan";
import { Action, Details, Note } from "./AssumptionsFields";

export function BudgetStartingPoint({ adopted, schoolId, vision, paths, disabled, onChange, onSection }) {
  const source = adopted.find(y => y.fiscalYear === vision.firstYear && y.plan?.totals);
  if (!source) return null;
  const programs = source.plan.programs || [];
  const rates = source.tuition?.rates || [];
  const unique = (rows, field, name) => {
    const matches = rows.filter(r => r[field] === name);
    return matches.length === 1 ? matches[0] : null;
  };
  const patch = (room, next) => onChange({ rooms: vision.rooms.map(r => r.id === room.id ? { ...r, ...next } : r) });
  const version = `/school/${schoolId}/plan/${source.plan.versionId}`;
  return <Details title="Start from your ratified budget" summary={vision.firstYear}>
    <Note>{source.plan.totals.students} children · {money(source.plan.totals.totalIncome)} income · {money(source.plan.totals.totalExpenses)} expenses. Review each amount against what has changed.</Note>
    {programs.map((p, i) => {
      const room = unique(vision.rooms, "name", p.name);
      const match = room && unique(programs, "name", p.name) && paths.find(path => path.id === room.id);
      const rate = unique(rates, "program", p.name);
      return <Stack key={i} spacing={.5}>
        <Note>{p.name} · {p.students} children planned for {p.seats} places{rate ? " at " + money(rate.annual) + " full tuition" : ""}.</Note>
        {!match ? <Note>Check the room names in your vision before copying these figures.</Note> : <>
          {rate && rate.annual !== room.tuition && <Action disabled={disabled} onClick={() => patch(room, {
            tuition: rate.annual, tuitionOverride: true, tuitionBase: room.tuitionBase ?? room.tuition,
          })}>Try the ratified price</Action>}
          {p.students !== match.students[0] && p.students <= room.seats && <Action disabled={disabled} onClick={() => {
            if (!window.confirm(`Try ${p.students} children in ${p.name}? This replaces Year 1 counts with an even age estimate. You can adjust it in Enrollment.`)) return;
            const cells = { ...room.cells };
            const keys = match.keys.map(row => row[0]);
            keys.forEach((key, j) => { cells[key] = Math.floor(p.students / keys.length) + Number(j < p.students % keys.length); });
            patch(room, { cells, imported: [...new Set([...(room.imported || []), ...keys])] });
            onSection("enrollment");
          }}>Try this enrollment</Action>}
        </>}
      </Stack>;
    })}
    <Link href={version}>Review the full budget</Link>
  </Details>;
}
