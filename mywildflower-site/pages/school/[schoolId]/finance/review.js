// To review. With the school's QuickBooks connected: the transactions this fiscal year still sitting in QuickBooks'
// uncategorized accounts. Categorizing them happens in the teacher leader's own Claude, with the QuickBooks connector,
// not in the app; they leave this list at the next read. Without QuickBooks, the sample preview.
import { useState } from "react";
import { useRouter } from "next/router";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Box, Chip, MenuItem, Select } from "@mui/material";
import { Typography, Button, Link } from "@ui";
import FinanceFrame, { Panel } from "@components/finance/FinanceFrame";
import { SAMPLE as S, money } from "@lib/financeSample";
import { useFinance, shortDay } from "@lib/finance";
import { Loading, Row } from "@components/finance/FinanceFrame";

function FromBooks({ qb, schoolId }) {
  const rows = qb.uncategorized;
  const total = rows.reduce((n, r) => n + Math.abs(r.amount), 0);
  return (
    <>
      <Panel title={rows.length ? `${rows.length} without a category, ${money(total, true)}` : "All caught up"}>
        <Typography variant="bodySmall" lightened>
          Transactions in QuickBooks' "Uncategorized" and "Ask My Accountant" accounts since {shortDay(qb.fiscal.startDate)}.
          To sort them, ask your own Claude (with the QuickBooks connector): "categorize my uncategorized transactions". It
          suggests a category for each from your past ones and your budget, and you say yes or change it.
        </Typography>
        <Box sx={{ mt: 1.5 }}>
          {rows.map((r, i) => (
            <Row key={`${r.date}-${i}`} left={r.what} sub={`${shortDay(r.date)} · ${r.type} · ${r.account}`} right={money(r.amount, true)} />
          ))}
        </Box>
      </Panel>
      <Typography variant="bodySmall" lightened>
        Not sure where something goes? <Link href={`/school/${schoolId}/finance/bookkeeper`}>Ask the bookkeeper</Link>.
      </Typography>
    </>
  );
}

const CATEGORIES = Array.from(new Set(S.budget.map((b) => b.line).concat(["Classroom supplies", "Repairs and maintenance", "Donations", "Reimbursement to staff", "Contractor"]))).sort();
const sureColor = { high: "success", medium: "warning", low: "default" };

export default function Review() {
  const { schoolId } = useRouter().query;
  const fin = useFinance(schoolId);
  const [rows, setRows] = useState(S.review.map((r) => ({ ...r, pick: r.suggest || "", done: false })));
  const set = (id, patch) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const left = rows.filter((r) => !r.done).length;
  if (fin.loading) return <FinanceFrame tab="/review" fin={fin}><Loading /></FinanceFrame>;
  if (fin.qb) return <FinanceFrame tab="/review" fin={fin}><FromBooks qb={fin.qb} schoolId={schoolId} /></FinanceFrame>;
  return (
    <FinanceFrame tab="/review" fin={fin}>
      <Panel
        title={left ? `${left} to check` : "All caught up"}
        action={
          <Button size="small" variant="outlined" onClick={() => setRows((rs) => rs.map((r) => (r.sure === "high" && r.pick ? { ...r, done: true } : r)))}>
            Accept every sure match
          </Button>
        }
      >
        <Typography variant="bodySmall" lightened>
          Claude looked at each transaction, your past categories and your budget, and suggested where it goes. Check
          it, change it if it's wrong, or send it to the bookkeeper.
        </Typography>
        <Box sx={{ mt: 2, display: "grid", gap: 1.5 }}>
          {rows.map((r) => (
            <Box key={r.id} sx={{ border: "1px solid #E5E5E5", borderRadius: 2, p: 1.5, opacity: r.done ? 0.5 : 1 }}>
              <Box sx={{ display: "flex", gap: 2, flexWrap: "wrap", alignItems: "baseline" }}>
                <Typography variant="bodyRegular" bold>
                  {r.what}
                </Typography>
                <Typography variant="bodySmall" lightened>
                  {r.date}
                </Typography>
                <Box sx={{ ml: "auto" }}>
                  <Typography variant="bodyRegular" bold>
                    {money(r.amount, true)}
                  </Typography>
                </Box>
              </Box>
              <Box sx={{ display: "flex", gap: 1.5, alignItems: "center", flexWrap: "wrap", mt: 1 }}>
                <Select size="small" displayEmpty value={r.pick} onChange={(e) => set(r.id, { pick: e.target.value })} disabled={r.done} sx={{ minWidth: 240, bgcolor: "white" }}>
                  <MenuItem value="">
                    <em>Choose a category</em>
                  </MenuItem>
                  {CATEGORIES.map((c) => (
                    <MenuItem key={c} value={c}>
                      {c}
                    </MenuItem>
                  ))}
                </Select>
                <Chip size="small" color={sureColor[r.sure]} label={r.suggest ? `Claude: ${r.sure} confidence` : "Claude isn't sure"} />
                {r.done ? (
                  <Chip size="small" color="success" label="Saved" />
                ) : (
                  <>
                    <Button size="small" variant="contained" disabled={!r.pick} onClick={() => set(r.id, { done: true })}>
                      Accept
                    </Button>
                    <Link href={`/school/${schoolId}/finance/bookkeeper?about=${encodeURIComponent(`${r.what} ${money(r.amount, true)} on ${r.date}`)}`}>
                      <Typography variant="bodySmall">Ask the bookkeeper</Typography>
                    </Link>
                  </>
                )}
              </Box>
              <Typography variant="bodySmall" lightened style={{ marginTop: 6 }}>
                {r.why}
              </Typography>
            </Box>
          ))}
        </Box>
      </Panel>
    </FinanceFrame>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}
