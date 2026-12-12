import { Card, Grid, Typography, Stack, Icon, Chip, Link } from "@ui";

// Cards for the areas of a school's work, used on the school home.
// An area is { name, about, icon, href, outside?, soon?, note? }. "outside" marks pages of the same app
// that are not part of this site (board, facilities): those get an ordinary link.

const Linked = ({ area, children }) =>
  area.outside ? (
    <a href={area.href} style={{ textDecoration: "none", color: "inherit" }}>
      {children}
    </a>
  ) : (
    <Link href={area.href} style={{ color: "inherit" }}>
      {children}
    </Link>
  );

export const AreaCard = ({ area }) => (
  <Linked area={area}>
    <Card elevated sx={{ height: "100%" }}>
      <Stack spacing={3} justifyContent="space-between" sx={{ height: "100%" }}>
        <Stack direction="row" spacing={3} alignItems="center">
          <Icon type={area.icon} variant="primary" />
          <Typography variant="bodyLarge" bold>
            {area.name}
          </Typography>
          {area.soon ? <Chip label="Coming soon" size="small" /> : null}
          {area.note ? <Chip label={area.note} size="small" variant="primary" /> : null}
        </Stack>
        <Typography variant="bodyRegular" lightened>
          {area.about}
        </Typography>
      </Stack>
    </Card>
  </Linked>
);

/** A smaller card, for areas you only need now and then. */
export const QuietAreaCard = ({ area }) => (
  <Linked area={area}>
    <Card variant="lightened" size="small" hoverable sx={{ height: "100%" }}>
      <Stack direction="row" spacing={3} alignItems="center">
        <Icon type={area.icon} variant="lightened" />
        <Stack spacing={0.5} sx={{ minWidth: 0 }}>
          <Typography variant="bodyRegular" bold>
            {area.name}
            {area.soon ? " (coming soon)" : ""}
          </Typography>
          <Typography variant="bodySmall" lightened>
            {area.about}
          </Typography>
        </Stack>
      </Stack>
    </Card>
  </Linked>
);

export const AreaSection = ({ title, intro, areas, quiet = false }) =>
  areas.length ? (
    <>
      <Grid item xs={12}>
        <Stack spacing={1} pt={quiet ? 2 : 6}>
          <Typography variant={quiet ? "h4" : "h3"} bold>
            {title}
          </Typography>
          {intro ? (
            <Typography variant={quiet ? "bodyRegular" : "bodyLarge"} lightened>
              {intro}
            </Typography>
          ) : null}
        </Stack>
      </Grid>
      <Grid item xs={12}>
        <Grid container spacing={quiet ? 3 : 6} alignItems="stretch">
          {areas.map((a) => (
            <Grid item xs={12} sm={6} xl={quiet ? 3 : 4} key={a.name}>
              {quiet ? <QuietAreaCard area={a} /> : <AreaCard area={a} />}
            </Grid>
          ))}
        </Grid>
      </Grid>
    </>
  ) : null;
