// The Library (Wildflower Wisdom inside MyWildflower). Behind the "library" beta switch: people without
// it are sent back to the Network page. The browse, resource and search screens replace this placeholder.
import { useEffect } from "react";
import { useRouter } from "next/router";
import { Stack } from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { PageContainer, Typography, Card } from "@ui";
import { useUserContext } from "@lib/useUserContext";
import useAuth from "@lib/utils/useAuth";
import { hasFeature } from "@lib/features";

const Library = () => {
  const { currentUser } = useUserContext();
  const router = useRouter();
  useAuth("/login");
  const allowed = hasFeature(currentUser, "library");

  useEffect(() => {
    if (currentUser && !allowed) router.replace("/network");
  }, [currentUser, allowed]);

  return (
    <PageContainer title="Library" isLoading={!currentUser || !allowed}>
      <Stack spacing={3}>
        <Typography variant="h3" bold>
          Library
        </Typography>
        <Card>
          <Typography variant="bodyRegular">
            The Wildflower Wisdom library is coming to MyWildflower. You can see this page because you are
            testing it. Use App feedback (in the menu) to tell us what you think.
          </Typography>
        </Card>
      </Stack>
    </PageContainer>
  );
};

export async function getServerSideProps({ locale }) {
  return {
    props: {
      ...(await serverSideTranslations(locale, ["common"])),
    },
  };
}

export default Library;
