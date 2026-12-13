// Month-end (preview): the close, split between what happens on its own, what the school does with Claude, and
// what Wildflower's central bookkeeper does, ending in the board's monthly report.
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Box, Chip } from "@mui/material";
import { Typography } from "@ui";
import FinanceFrame, { Panel } from "@components/finance/FinanceFrame";
import { SAMPLE as S } from "@lib/financeSample";

export default function MonthEnd() {
  const done = S.close.filter((c) => c.done).length;
  return (
    <FinanceFrame tab="/month-end">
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
      <Typography variant="bodySmall" lightened>
        You should almost never need to open QuickBooks. When something is complicated, the bookkeeper sits with you in
        QuickBooks; everything routine happens here.
      </Typography>
    </FinanceFrame>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}
