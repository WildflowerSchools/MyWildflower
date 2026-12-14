// Frame for the finance pages: tabs across the top and the "preview" notice. The pages are mockups with sample
// numbers until the school's QuickBooks is connected; "Ask a bookkeeper" is real (a Support@ topic).
import { useRouter } from "next/router";
import NextLink from "next/link";
import { Alert, Box } from "@mui/material";
import { PageContainer, Stack, Typography } from "@ui";
import useAuth from "@lib/utils/useAuth";

const TABS = [
  ["", "Overview"],
  ["/review", "To review"],
  ["/budget", "Budget vs actual"],
  ["/month-end", "Month-end"],
  ["/tuition", "Tuition"],
  ["/bills", "Bills to pay"],
  ["/loans", "Loans"],
  ["/public-funding", "Public funding"],
  ["/bookkeeper", "Ask a bookkeeper"],
];

export default function FinanceFrame({ tab, children, sample = true, note }) {
  const router = useRouter();
  const { schoolId } = router.query;
  useAuth("/login");
  const base = `/school/${schoolId}/finance`;
  return (
    <PageContainer title="Finance">
      <Stack spacing={3}>
        <Typography variant="h2">Finance</Typography>
        <Box sx={{ display: "flex", gap: 3, borderBottom: "1px solid #E5E5E5", overflowX: "auto" }}>
          {TABS.map(([p, label]) => {
            const on = tab === (p || "/");
            return (
                <Box
                  key={label}
                  component={NextLink}
                  href={`${base}${p}`}
                  sx={{
                    pb: 1.25,
                    whiteSpace: "nowrap",
                    fontWeight: 600,
                    fontSize: 15,
                    textDecoration: "none",
                    borderBottom: "2px solid",
                    borderColor: on ? "#00A69C" : "transparent",
                    color: on ? "#007E77" : "#6B6B6B",
                  }}
                >
                  {label}
                </Box>
            );
          })}
        </Box>
        {sample ? (
          <Alert severity="info">
            Preview with sample numbers. This is how finance will work once your school's QuickBooks, Stripe and Gusto are
            connected; nothing here is your school's data yet.
          </Alert>
        ) : note ? <Alert severity="info">{note}</Alert> : null}
        {children}
      </Stack>
    </PageContainer>
  );
}

export const Panel = ({ title, action, children }) => (
  <Box sx={{ bgcolor: "white", border: "1px solid #E5E5E5", borderRadius: 2, p: 2.5 }}>
    {title ? (
      <Box sx={{ display: "flex", alignItems: "baseline", mb: 1.5, gap: 2 }}>
        <Typography variant="bodyLarge" bold>
          {title}
        </Typography>
        {action ? <Box sx={{ ml: "auto" }}>{action}</Box> : null}
      </Box>
    ) : null}
    {children}
  </Box>
);

export const Bar = ({ value, max, color = "#00A69C" }) => (
  <Box sx={{ height: 8, bgcolor: "#EEF2F1", borderRadius: 4, overflow: "hidden" }}>
    <Box sx={{ width: `${Math.min(100, Math.round((value / Math.max(1, max)) * 100))}%`, height: "100%", bgcolor: color }} />
  </Box>
);

export const Row = ({ left, right, sub }) => (
  <Box sx={{ display: "flex", gap: 2, py: 1, borderTop: "1px solid #F0F0F0", "&:first-of-type": { borderTop: 0 } }}>
    <Box sx={{ flex: 1, minWidth: 0 }}>
      <Typography variant="bodyRegular">{left}</Typography>
      {sub ? (
        <Typography variant="bodySmall" lightened>
          {sub}
        </Typography>
      ) : null}
    </Box>
    <Typography variant="bodyRegular" bold>
      {right}
    </Typography>
  </Box>
);
