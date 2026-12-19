// Keep the illustrative close separate from the school's real board updates.
import { useRouter } from "next/router";
import { useEffect, useState } from "react";
import { hostRequest } from "@lib/appFeedback";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Box, Chip } from "@mui/material";
import { Typography } from "@ui";
import FinanceFrame, { Panel } from "@components/finance/FinanceFrame";
import { SAMPLE as S } from "@lib/financeSample";

export default function MonthEnd() {
  const { query: { schoolId } } = useRouter();
  const [desk, setDesk] = useState(null);
  useEffect(() => {
    let active = true;
    setDesk(null);
    if (schoolId) hostRequest(`/api/finance/board-updates/schools/${encodeURIComponent(schoolId)}`)
      .then((d) => { if (active) setDesk(d); })
      .catch(() => { if (active) setDesk(null); });
    return () => { active = false; };
  }, [schoolId]);
  const current = desk?.schoolKey === schoolId ? desk : null;
  const last = current?.revisions?.[0];
  const done = S.close.filter((c) => c.done).length;
  return (
    <FinanceFrame tab="/month-end" sample={false}>
      <Panel title="Board financial update">
        <Typography variant="bodyRegular">
          Choose the last month of your reporting period. Check enrollment, earnings and cash with your bookkeeper,
          then prepare a short update for treasurer review.
        </Typography>
        <Box sx={{ display: "flex", gap: 2, alignItems: "center", flexWrap: "wrap", mt: 2 }}>
          {schoolId && (!current || current.canPrepare) && (
            <Box component="a" href={`/board/financial-update?school=${encodeURIComponent(schoolId)}`}
              sx={{ bgcolor: "#007E77", color: "white", fontWeight: 600, borderRadius: 1, py: 1, px: 2, "&:hover": { bgcolor: "#005651" } }}>
              Prepare an update
            </Box>
          )}
          {current && <a href={`/board/${current.boardId}/financial-updates`}>Review and attach updates</a>}
          {last && <Chip label={`${last.period} · version ${last.revision} · ${last.status}`} />}
        </Box>
      </Panel>
      <details>
        <summary style={{ cursor: "pointer" }}>Example month-end checklist · sample data</summary>
      <Panel title={`Closing December: ${done} of ${S.close.length} done`}>
        {S.close.map((c) => (
          <Box key={c.step} sx={{ display: "flex", gap: 2, alignItems: "center", py: 1.25, borderTop: "1px solid #F0F0F0" }}>
            <Box sx={{ width: 22, height: 22, borderRadius: "50%", border: "2px solid", borderColor: c.done ? "#00A69C" : "#CFCFCF", bgcolor: c.done ? "#00A69C" : "transparent", color: "white", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13 }}>
              {c.done ? "✓" : ""}
            </Box>
            <Box sx={{ flex: 1 }}>
              <Typography variant="bodyRegular">{c.step}</Typography>
              <Typography variant="bodySmall" lightened>
                {c.owner}
              </Typography>
            </Box>
            <Chip size="small" label={c.status} color={c.done ? "success" : "default"} />
          </Box>
        ))}
      </Panel>
      </details>
    </FinanceFrame>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}
