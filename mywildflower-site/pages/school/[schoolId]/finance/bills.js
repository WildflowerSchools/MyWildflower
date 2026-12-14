// Bills to pay. With the school's QuickBooks connected: its unpaid bills, overdue first, read only (they are paid in
// QuickBooks or the school's bill-pay service). Without it, the sample preview of the approve-and-pay flow, where
// nothing is paid.
import { useState } from "react";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Box, Chip, ToggleButton, ToggleButtonGroup } from "@mui/material";
import { Typography, Button } from "@ui";
import { useRouter } from "next/router";
import FinanceFrame, { Panel, Loading } from "@components/finance/FinanceFrame";
import { MORE, money } from "@lib/financeSample";
import { useFinance, shortDay } from "@lib/finance";

function FromBooks({ qb }) {
  const total = qb.bills.reduce((n, b) => n + b.amount, 0);
  const overdue = qb.bills.filter((b) => b.overdue);
  const soon = qb.bills.filter((b) => !b.overdue && b.due && (Date.parse(b.due) - Date.parse(qb.asOf)) / 86400000 <= 30);
  return (
    <>
      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(3, minmax(0,1fr))" }, gap: 2 }}>
        <Panel title="Unpaid in all"><Typography variant="h2">{money(total)}</Typography><Typography variant="bodySmall" lightened>{qb.bills.length} bills</Typography></Panel>
        <Panel title="Overdue"><Typography variant="h2">{money(overdue.reduce((n, b) => n + b.amount, 0))}</Typography><Typography variant="bodySmall" lightened>{overdue.length} bills past their due date</Typography></Panel>
        <Panel title="Due in the next 30 days"><Typography variant="h2">{money(soon.reduce((n, b) => n + b.amount, 0))}</Typography><Typography variant="bodySmall" lightened>{soon.length} bills</Typography></Panel>
      </Box>
      <Panel title="Unpaid bills in QuickBooks">
        {qb.bills.length ? qb.bills.map((b) => (
          <Box key={b.id} sx={{ display: "flex", gap: 2, alignItems: "center", py: 1.25, borderTop: "1px solid #F0F0F0", flexWrap: "wrap" }}>
            <Box sx={{ flex: "1 1 260px", minWidth: 0 }}>
              <Typography variant="bodyRegular" bold>{b.vendor}</Typography>
              <Typography variant="bodySmall" lightened>{b.what}</Typography>
            </Box>
            <Typography variant="bodySmall" lightened sx={{ width: 120 }}>{b.due ? `Due ${shortDay(b.due)}` : "No due date"}</Typography>
            {b.overdue ? <Chip size="small" label="Overdue" color="error" /> : <Chip size="small" label="To pay" color="primary" />}
            <Typography variant="bodyRegular" bold sx={{ width: 90, textAlign: "right" }}>{money(b.amount, true)}</Typography>
          </Box>
        )) : <Typography variant="bodySmall" lightened>No unpaid bills. Bills entered in QuickBooks show here until they are paid.</Typography>}
      </Panel>
      <Typography variant="bodySmall" lightened>
        Pay bills in QuickBooks (or the bill-pay service it uses); they leave this list at the next read. Approving and
        scheduling payments from MyWildflower comes later.
      </Typography>
    </>
  );
}

const STATUS = {
  approve: { label: "Needs approval", color: "warning" },
  receipt: { label: "Needs the bill", color: "warning" },
  scheduled: { label: "Scheduled", color: "primary" },
  paid: { label: "Paid", color: "success" },
};

export default function Bills() {
  const fin = useFinance(useRouter().query.schoolId);
  const [show, setShow] = useState("open");
  if (fin.loading) return <FinanceFrame tab="/bills" fin={fin}><Loading /></FinanceFrame>;
  if (fin.qb) return <FinanceFrame tab="/bills" fin={fin}><FromBooks qb={fin.qb} /></FinanceFrame>;
  const list = MORE.bills.filter((b) => (show === "open" ? b.status !== "paid" : b.status === "paid"));
  const due = MORE.bills.filter((b) => b.status !== "paid").reduce((n, b) => n + b.amount, 0);
  const waiting = MORE.bills.filter((b) => b.status === "approve" || b.status === "receipt");
  return (
    <FinanceFrame tab="/bills" fin={fin}>
      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(3, minmax(0,1fr))" }, gap: 2 }}>
        <Panel title="Due in the next 30 days"><Typography variant="h2">{money(due)}</Typography></Panel>
        <Panel title="Waiting on you"><Typography variant="h2">{waiting.length}</Typography><Typography variant="bodySmall" lightened>to approve or attach</Typography></Panel>
        <Panel title="How bills get here">
          <Typography variant="bodySmall">Forward a bill to the school's bills address, upload a photo, or set up a recurring one. Claude reads it and fills in the vendor, amount, due date and budget line.</Typography>
        </Panel>
      </Box>
      <Panel title="Bills" action={
        <ToggleButtonGroup size="small" exclusive value={show} onChange={(_, v) => v && setShow(v)}>
          <ToggleButton value="open">To pay</ToggleButton>
          <ToggleButton value="paid">Paid</ToggleButton>
        </ToggleButtonGroup>
      }>
        {list.map((b) => (
          <Box key={b.id} sx={{ display: "flex", gap: 2, alignItems: "center", py: 1.25, borderTop: "1px solid #F0F0F0", flexWrap: "wrap" }}>
            <Box sx={{ flex: "1 1 260px", minWidth: 0 }}>
              <Typography variant="bodyRegular" bold>{b.vendor}</Typography>
              <Typography variant="bodySmall" lightened>{b.what} · {b.account} · {b.from}</Typography>
            </Box>
            <Typography variant="bodySmall" lightened sx={{ width: 120 }}>
              {b.status === "paid" ? `Paid ${b.paidOn}` : b.status === "scheduled" ? `Pays ${b.payOn}` : `Due ${b.due}`}
            </Typography>
            <Chip size="small" label={STATUS[b.status].label} color={STATUS[b.status].color} />
            <Typography variant="bodyRegular" bold sx={{ width: 90, textAlign: "right" }}>{money(b.amount)}</Typography>
            <Box sx={{ width: 120, textAlign: "right" }}>
              {b.status === "approve" ? <Button small variant="contained" disabled>Approve</Button> : b.status === "receipt" ? <Button small variant="light" disabled>Attach bill</Button> : null}
            </Box>
          </Box>
        ))}
      </Panel>
      <Typography variant="bodySmall" lightened>
        Spending rules from the school's finance policy apply: bills over the limit the board set need a second approver.
        Payments go out from the school's bank through the bill-pay service and land in QuickBooks on their own.
      </Typography>
    </FinanceFrame>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}
