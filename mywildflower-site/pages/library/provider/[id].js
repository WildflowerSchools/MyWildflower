// One provider's card in Wisdom: /library/provider/<Field Guide provider id>.
import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import { Stack, Skeleton, Alert } from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import LibraryPage, { useLibraryAccess } from "@components/library/LibraryPage";
import ProviderCard from "@components/library/ProviderCard";
import { providersApi } from "@lib/providers";

const GROUP_TITLES = { coaches: "Coaches", consultants: "Consultants and trainers", vendors: "Vendors" };

export default function ProviderPage() {
  const router = useRouter();
  const { ready } = useLibraryAccess();
  const id = typeof router.query.id === "string" ? router.query.id : null;
  const [provider, setProvider] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (!ready || !id) return;
    setError(null);
    providersApi
      .one(id)
      .then((r) => setProvider(r.provider))
      .catch((e) => setError(e.message));
  }, [ready, id]);
  const group = provider?.groups?.[0] || "vendors";
  return (
    <LibraryPage heading={provider?.name || "Provider"} crumbs={[{ label: GROUP_TITLES[group], href: `/library/providers/${group}` }]}>
      <Stack spacing={2}>
        {error ? <Alert severity="error">{error}</Alert> : null}
        {!provider && !error ? <Skeleton variant="rounded" height={400} /> : null}
        {provider ? <ProviderCard provider={provider} showName={false} /> : null}
      </Stack>
    </LibraryPage>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}
