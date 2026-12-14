// A school's Startup Journey worksheets on School documents: the fixed-structure templates (school name proposal,
// timeline reflection) as screens in MyWildflower, so the answers stay with the school instead of in copied Google Docs.
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/router";
import { Alert, Chip, Skeleton } from "@mui/material";
import { Card, Stack, Typography, Button, Link } from "@ui";
import { worksheetsApi } from "@lib/worksheets";
import { DOC_STAGES, when } from "@lib/schoolDocs";

export default function SchoolWorksheets({ schoolId, schoolName }) {
  const router = useRouter();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null);

  const load = useCallback(async () => {
    if (!schoolId) return;
    try {
      setData(await worksheetsApi.list(schoolId));
    } catch (e) {
      setError(e.message);
    }
  }, [schoolId]);
  useEffect(() => {
    load();
  }, [load]);

  const start = async (kind) => {
    setBusy(kind);
    setError(null);
    try {
      const r = await worksheetsApi.start({ schoolKey: schoolId, schoolName, kind });
      router.push(`/school/${schoolId}/documents/worksheets/${r.worksheet.id}`);
    } catch (e) {
      setError(e.message);
      setBusy(null);
    }
  };

  return (
    <Card>
      <Stack spacing={3}>
        <Stack spacing={1}>
          <Typography variant="h4" bold>
            Worksheets
          </Typography>
          <Typography variant="bodyRegular" lightened>
            Startup Journey worksheets you fill in right here. Everyone at the school sees the same answers, and they save as
            you type.
          </Typography>
        </Stack>
        {error ? (
          <Alert severity="error" onClose={() => setError(null)}>
            {error}
          </Alert>
        ) : null}
        {!data ? (
          <Skeleton height={80} />
        ) : (
          <>
            {data.worksheets.map((w) => (
              <Stack
                key={w.id}
                direction={{ xs: "column", sm: "row" }}
                spacing={2}
                justifyContent="space-between"
                alignItems={{ sm: "center" }}
                sx={{ borderTop: "1px solid #EAEAEA", pt: 2 }}
              >
                <Stack spacing={0.5}>
                  <Stack direction="row" spacing={1} alignItems="center">
                    <Chip size="small" color={w.status === "done" ? "success" : "default"} label={w.status === "done" ? "Done" : "Working"} />
                    <Link href={`/school/${schoolId}/documents/worksheets/${w.id}`}>
                      <Typography variant="bodyRegular" bold highlight>
                        {w.title}
                      </Typography>
                    </Link>
                  </Stack>
                  <Typography variant="bodySmall" lightened>
                    {w.answered} of {w.questions} answered · changed {when(w.updatedAt)}
                    {w.sentRequestId ? " · sent to Wildflower" : ""}
                  </Typography>
                </Stack>
                <Link href={`/school/${schoolId}/documents/worksheets/${w.id}`}>
                  <Button small variant="light">
                    <Typography variant="bodySmall" bold>
                      Open
                    </Typography>
                  </Button>
                </Link>
              </Stack>
            ))}
            <Stack direction={{ xs: "column", md: "row" }} spacing={2} sx={{ borderTop: data.worksheets.length ? "1px solid #EAEAEA" : "none", pt: data.worksheets.length ? 2 : 0 }}>
              {data.available
                .filter((a) => a.many || !a.started)
                .map((a) => (
                  <Card key={a.kind} variant="lightened" sx={{ flex: 1 }}>
                    <Stack spacing={1.5}>
                      <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                        {a.stages.map((s) => (
                          <Chip key={s} size="small" label={DOC_STAGES.find((x) => x.value === s)?.label ?? s} />
                        ))}
                      </Stack>
                      <Typography variant="bodyLarge" bold>
                        {a.title}
                      </Typography>
                      <Typography variant="bodySmall" lightened>
                        {a.about}
                      </Typography>
                      <Button small variant="light" disabled={!!busy} onClick={() => start(a.kind)}>
                        <Typography variant="bodySmall" bold>
                          {busy === a.kind ? "Starting…" : a.started ? "Start another" : "Start"}
                        </Typography>
                      </Button>
                    </Stack>
                  </Card>
                ))}
            </Stack>
          </>
        )}
      </Stack>
    </Card>
  );
}
