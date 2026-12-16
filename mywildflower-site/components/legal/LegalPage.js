// Public page layout for the privacy policy and terms of use (no sign-in needed, no menu).
import Head from "next/head";
import { Grid, Stack, Typography, PageContainer, Link } from "@ui";

export function Section({ title, children }) {
  return (
    <Stack spacing={1.5}>
      <Typography variant="h4" bold>{title}</Typography>
      {children}
    </Stack>
  );
}

export function P({ children }) {
  return <Typography variant="bodyRegular">{children}</Typography>;
}

export function Bullets({ items }) {
  return (
    <ul style={{ margin: 0, paddingLeft: 22 }}>
      {items.map((t, i) => (
        <li key={i} style={{ marginBottom: 6 }}><Typography variant="bodyRegular">{t}</Typography></li>
      ))}
    </ul>
  );
}

export const SUPPORT = <Link href="mailto:support@wildflowerschools.org">support@wildflowerschools.org</Link>;

export default function LegalPage({ title, updated, children }) {
  return (
    <PageContainer hideNav>
      <Head><title>{`${title} · MyWildflower`}</title></Head>
      <Grid container justifyContent="center">
        <Grid item xs={12} sm={10} md={8} lg={7}>
          <Stack spacing={4} sx={{ py: 6 }}>
            <Stack spacing={1}>
              <Typography variant="h2">{title}</Typography>
              <Typography variant="bodySmall" lightened>MyWildflower, run by The Wildflower Foundation. Last updated {updated}.</Typography>
            </Stack>
            {children}
            <Typography variant="bodySmall" lightened>
              See also the <Link href="/privacy">privacy policy</Link> and the <Link href="/terms-of-use">terms of use</Link>.
            </Typography>
          </Stack>
        </Grid>
      </Grid>
    </PageContainer>
  );
}
