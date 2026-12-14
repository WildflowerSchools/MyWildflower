// A notice naming the filing a part of the app waits on for a startup school (Matt, Dec 14 2026: legal and money
// steps are hard stops, the rest get a notice). The server decides: nothing shows for an open school, or once the
// filing is done. area: enrollment | fundraising | hiring | finance.
import { useEffect, useState } from "react";
import { Alert } from "@mui/material";
import { Link } from "@ui";
import { filingsApi } from "@lib/filings";

export default function WaitNotice({ schoolId, area }) {
  const [wait, setWait] = useState(null);
  useEffect(() => {
    if (!schoolId) return;
    let live = true;
    filingsApi.waits(schoolId, area).then((r) => { if (live) setWait(r?.wait ?? null); }, () => {});
    return () => { live = false; };
  }, [schoolId, area]);
  if (!wait) return null;
  return (
    <Alert severity="warning">
      {wait.text} <Link href={wait.link}>Open the filing</Link>.
    </Alert>
  );
}
