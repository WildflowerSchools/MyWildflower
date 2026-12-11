// Pieces of the staff material-type editor: the objectives (rubric) editor and the job list.
import { useEffect, useState } from "react";
import { Stack, Button, TextField, Box } from "@mui/material";
import { Typography } from "@ui";
import { libraryApi } from "@lib/library";

export function useTypeJobs(ready) {
  const [jobs, setJobs] = useState([]);
  useEffect(() => {
    if (ready) libraryApi.types().then((r) => setJobs(r.jobs || [])).catch(() => {});
  }, [ready]);
  return jobs;
}

export function RubricEditor({ rubric, onChange }) {
  const set = (i, k, v) => onChange(rubric.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  return (
    <Stack spacing={1}>
      <Typography variant="bodySmall" bold>
        Objectives (each scored 1 to 5; writers see them as "Objectives")
      </Typography>
      {rubric.map((r, i) => (
        <Box key={i} sx={{ display: "grid", gap: 1, gridTemplateColumns: { xs: "1fr", md: "1fr 2fr auto" }, alignItems: "center" }}>
          <TextField size="small" placeholder="Criterion" value={r.criterion} onChange={(e) => set(i, "criterion", e.target.value)} />
          <TextField size="small" placeholder="What a 5 looks like" value={r.description} onChange={(e) => set(i, "description", e.target.value)} />
          <Button size="small" color="error" onClick={() => onChange(rubric.filter((_, j) => j !== i))}>
            Remove
          </Button>
        </Box>
      ))}
      <Button size="small" sx={{ alignSelf: "flex-start" }} disabled={rubric.length >= 8} onClick={() => onChange([...rubric, { criterion: "", description: "" }])}>
        Add objective
      </Button>
    </Stack>
  );
}
