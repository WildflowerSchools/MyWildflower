import { useEffect, useState } from "react";
import { Grid, Card, Typography, Stack, Icon, IconButton, Link, Chip } from "./ui";
import { libraryLinkFor } from "@lib/library";

// A resource on a checklist step. When the Library has the same resource (a Connected post or a
// Google file it holds), it opens the Library's page inside the app; otherwise the link opens in a
// new tab as before.
const Resource = ({ title, link, description }) => {
  const [inLibrary, setInLibrary] = useState(null);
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
          {inLibrary ? (
            <Stack direction="row" spacing={2} alignItems="center">
              <Chip label="In the Library" size="small" variant="primary" />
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

  return inLibrary ? (
    <Link href={`/library/item/${inLibrary.id}`} aria-label={`${title}, in the Library`}>
      {body}
    </Link>
  ) : (
    body
  );
};

export default Resource;
