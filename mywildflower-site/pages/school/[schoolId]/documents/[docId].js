// One school document, open for editing inside MyWildflower (Google's own editor, embedded), with a way
// out to Google Docs and to share it again with everyone now at the school.
import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Alert, Box, Skeleton } from "@mui/material";
import { PageContainer, Stack, Typography, Button, Link } from "@ui";
import useAuth from "@lib/utils/useAuth";
import { docsApi, kindLabel, when } from "@lib/schoolDocs";

export default function SchoolDocument() {
  const router = useRouter();
  const { schoolId, docId } = router.query;
  useAuth("/login");
  const [doc, setDoc] = useState(null);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!docId) return;
    docsApi.get(docId).then(setDoc).catch((e) => setError(e.message));
  }, [docId]);

  const share = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await docsApi.share(docId);
      setNotice(`Shared with ${r.shared} ${r.shared === 1 ? "person" : "people"} at the school.`);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!window.confirm("Take this document off your school's list? The file stays in Google Drive.")) return;
    try {
      await docsApi.remove(docId);
      router.push(`/school/${schoolId}/documents`);
    } catch (e) {
      setError(e.message);
    }
  };

  const embed = doc && doc.kind !== "file" ? doc.url : null;

  return (
    <PageContainer title={doc?.title || "School document"}>
      <Stack spacing={3}>
        <Link href={`/school/${schoolId}/documents`}>
          <Typography variant="bodyRegular" highlight>
            ← All of your school's documents
          </Typography>
        </Link>
        {error ? <Alert severity="error" onClose={() => setError(null)}>{error}</Alert> : null}
        {notice ? <Alert severity="success" onClose={() => setNotice(null)}>{notice}</Alert> : null}
        {!doc && !error ? <Skeleton height={300} /> : null}
        {doc ? (
          <>
            <Stack direction={{ xs: "column", md: "row" }} spacing={2} justifyContent="space-between" alignItems={{ md: "center" }}>
              <Stack spacing={0.5}>
                <Typography variant="h3" bold>
                  {doc.title}
                </Typography>
                <Typography variant="bodySmall" lightened>
                  {kindLabel(doc.kind)}
                  {doc.editedAt ? ` · edited ${when(doc.editedAt)}${doc.editedBy ? ` by ${doc.editedBy}` : ""}` : ""}
                </Typography>
              </Stack>
              <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                <a href={doc.url} target="_blank" rel="noreferrer">
                  <Button small variant="light">
                    <Typography variant="bodySmall" bold>
                      Open in Google {kindLabel(doc.kind) === "Sheet" ? "Sheets" : kindLabel(doc.kind) === "Slides" ? "Slides" : "Docs"}
                    </Typography>
                  </Button>
                </a>
                {doc.madeByApp ? (
                  <Button small variant="text" disabled={busy} onClick={share}>
                    <Typography variant="bodySmall" highlight>
                      Share with everyone at the school
                    </Typography>
                  </Button>
                ) : null}
                <Button small variant="text" onClick={remove}>
                  <Typography variant="bodySmall" lightened>
                    Remove from list
                  </Typography>
                </Button>
              </Stack>
            </Stack>
            {embed ? (
              <Box sx={{ border: "1px solid #EAEAEA", borderRadius: 2, overflow: "hidden", height: "calc(100vh - 260px)", minHeight: 480 }}>
                <iframe title={doc.title} src={embed} style={{ width: "100%", height: "100%", border: 0 }} allow="clipboard-read; clipboard-write" />
              </Box>
            ) : (
              <Alert severity="info">This file can't be shown here. Open it in Google Drive.</Alert>
            )}
            <Typography variant="bodySmall" lightened>
              If the document asks you to sign in or request access, sign in to Google with your school account, or open
              it in Google Docs.
            </Typography>
          </>
        ) : null}
      </Stack>
    </PageContainer>
  );
}

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}
