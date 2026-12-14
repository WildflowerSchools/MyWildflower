import { useEffect, useState } from "react";
import { Grid, Card, Typography, Stack, Icon, IconButton, Link, Chip } from "./ui";
import { useRouter } from "next/router";
import { libraryLinkFor } from "@lib/library";
import { formForLink } from "@lib/forms";
import { worksheetForLink } from "@lib/worksheets";

// A resource on a checklist step. When the Library has the same resource (a Connected post or a
// Google file it holds), it opens the Library's page inside the app; otherwise the link opens in a
// new tab as before. An old Typeform or Google Form that MyWildflower now has as its own form opens that form, and an
// old Google Doc template that is now a worksheet or a School documents album opens that.
const Resource = ({ title, link, description }) => {
  const router = useRouter();
  const schoolId = router.query.schoolId;
  const [inLibrary, setInLibrary] = useState(null);
  const [form, setForm] = useState(null);
  const inApp = worksheetForLink(link, schoolId);
  useEffect(() => {
    let live = true;
    setForm(null);
    formForLink(link).then((hit) => live && setForm(hit));
    return () => { live = false; };
  }, [link]);
  useEffect(() => {
    let live = true;
    setInLibrary(null);
    libraryLinkFor(link).then((hit) => live && setInLibrary(hit));
    return () => {
      live = false;
    };
  }, [link]);

  const body = (
    <Card variant="lightened" size="small">
      <Grid
        container
        alignItems={description ? "flex-start" : "center"}
        justifyContent="space-between"
        spacing={4}
      >
        <Grid item flex={1}>
          <Stack
            direction="row"
            spacing={4}
            alignItems={description ? "flex-start" : "center"}
          >
            <Grid item>
              <Icon type="link" variant="primary" />
            </Grid>
            <Stack spacing={description && 2}>
              <Typography variant="bodyLarge" bold>
                {title}
              </Typography>
              {description && (
                <Typography variant="bodySmall" lightened>
                  {description}
                </Typography>
              )}
            </Stack>
          </Stack>
        </Grid>
        <Grid item>
          {inApp ? (
            <Stack direction="row" spacing={2} alignItems="center">
              <Chip label={inApp.label} size="small" variant="primary" />
              <IconButton>
                <Icon type="chevronRight" variant="lightened" />
              </IconButton>
            </Stack>
          ) : form && schoolId ? (
            <Stack direction="row" spacing={2} alignItems="center">
              <Chip label="Fill in here" size="small" variant="primary" />
              <IconButton>
                <Icon type="chevronRight" variant="lightened" />
              </IconButton>
            </Stack>
          ) : inLibrary ? (
            <Stack direction="row" spacing={2} alignItems="center">
              <Chip label="In Wisdom" size="small" variant="primary" />
              <IconButton>
                <Icon type="chevronRight" variant="lightened" />
              </IconButton>
            </Stack>
          ) : (
            <a href={link} target="_blank" rel="noopener noreferrer">
              <IconButton>
                <Icon type="linkExternal" variant="lightened" />
              </IconButton>
            </a>
          )}
        </Grid>
      </Grid>
    </Card>
  );

  if (inApp) {
    return (
      <Link href={inApp.href} aria-label={`${title}, in MyWildflower`}>
        {body}
      </Link>
    );
  }
  if (form && schoolId) {
    return (
      <Link href={`/school/${schoolId}/forms/${form.key}`} aria-label={`${title}, a form in MyWildflower`}>
        {body}
      </Link>
    );
  }
  return inLibrary ? (
    <Link href={`/library/item/${inLibrary.id}`} aria-label={`${title}, in Wisdom`}>
      {body}
    </Link>
  ) : (
    body
  );
};

export default Resource;
