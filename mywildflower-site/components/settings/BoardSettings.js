// Board settings: the board tool's own Settings tab (bylaws, meetings and agenda, role description, public page,
// sharing), shown here inside School settings so there is one copy of it. The board tool draws it at
// /board/:id?tab=settings&embed=1 without its menu, heading or tabs, and tells this page how tall it is.
import { useEffect, useRef, useState } from "react";
import { Box, Skeleton } from "@mui/material";
import { Card, Stack, Typography, Button, Link } from "@ui";
import { useMenu } from "@lib/menu";

export default function BoardSettings({ schoolId }) {
  const menu = useMenu();
  const frame = useRef(null);
  const [height, setHeight] = useState(900);
  useEffect(() => {
    const onMessage = (e) => {
      if (e.origin !== window.location.origin || e.source !== frame.current?.contentWindow) return;
      if (e.data?.type === "mw-embed-height" && Number(e.data.height) > 0) setHeight(Math.ceil(e.data.height) + 8);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);
  if (!menu) return <Skeleton height={300} />;
  const school = (menu.schools || []).find((s) => s.key === schoolId);
  if (!school?.boardId) {
    return (
      <Card>
        <Stack spacing={2}>
          <Typography variant="bodyRegular">Your school hasn't set up its board in MyWildflower yet. Its settings show here once it has.</Typography>
          <Link href="/board"><Button small><Typography variant="bodySmall" bold light>Set up your board</Typography></Button></Link>
        </Stack>
      </Card>
    );
  }
  return (
    <Box
      component="iframe"
      ref={frame}
      title="Board settings"
      src={`/board/${school.boardId}?tab=settings&embed=1`}
      sx={{ width: "100%", height, border: 0, display: "block", bgcolor: "transparent" }}
    />
  );
}
