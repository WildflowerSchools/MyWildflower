// The writing workspace for one kind of document: what good looks like, a place to write, upload or link
// a draft ("Draft it for me" too), the objectives the reviewer uses, and resources alongside.
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/router";
import { Stack, Alert, Skeleton, Box, Button, TextField, Tabs, Tab } from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Card, Typography, Link } from "@ui";
import LibraryPage, { useLibraryAccess } from "@components/library/LibraryPage";
import LibraryFilters from "@components/library/LibraryFilters";
import ItemCard from "@components/library/ItemCard";
import Markdown from "@components/library/Markdown";
import { useLibraryFilters, filterKey } from "@lib/libraryFilters";
import { libraryApi } from "@lib/library";

const q1 = (v) => (typeof v === "string" ? v : "");

const MaterialType = () => {
  const { ready } = useLibraryAccess();
  const filters = useLibraryFilters(ready);
  const router = useRouter();
  const key = q1(router.query.key);
  const parentId = q1(router.query.resubmit) || undefined;
  const fk = filterKey(filters);
  const [data, setData] = useState(null);
  const [sug, setSug] = useState(null);
  const [schoolCount, setSchoolCount] = useState(0);
  const [error, setError] = useState(null);
  const [mode, setMode] = useState("write");
  const [guideOpen, setGuideOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [file, setFile] = useState(null);
  const [docUrl, setDocUrl] = useState("");
  const [busy, setBusy] = useState(null);
  const [notice, setNotice] = useState(null);
  const fileRef = useRef(null);

  useEffect(() => {
    if (router.isReady && q1(router.query.text)) setText(q1(router.query.text));
  }, [router.isReady]);

  useEffect(() => {
    if (!ready || !key || !filters.loaded) return;
    libraryApi.type(key, filters).then(setData).catch((e) => setError(e.status === 404 ? "This kind of document was not found." : e.message));
    libraryApi.typeSuggested(key, filters).then(setSug).catch(() => setSug(null));
  }, [ready, key, filters.loaded, fk]);

  useEffect(() => {
    if (!ready) return;
    libraryApi.schoolMaterials().then((d) => setSchoolCount(d.materials.length)).catch(() => {});
  }, [ready]);

  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  const canSubmit = mode === "write" ? text.trim().length >= 40 : mode === "upload" ? !!file : docUrl.trim().length > 10;

  const draftForMe = async () => {
    setBusy("draft");
    setNotice(null);
    try {
      const r = await libraryApi.draftForMe(key, text);
      setText(r.text);
      setMode("write");
      setNotice({ severity: "success", text: "Draft ready. Read it closely and make it yours. Placeholders in [brackets] need your facts." });
    } catch (e) {
      setNotice({ severity: e.status === 429 ? "info" : "error", text: e.message });
    } finally {
      setBusy(null);
    }
  };

  const submit = async () => {
    setBusy("submit");
    setNotice(null);
    const fd = new FormData();
    fd.set("typeKey", key);
    if (title) fd.set("title", title);
    if (mode === "upload" && file) fd.set("file", file);
    else if (mode === "link" && docUrl) fd.set("docUrl", docUrl.trim());
    else fd.set("text", text);
    if (parentId) fd.set("parentId", parentId);
    try {
      const r = await libraryApi.submitDraft(fd);
      router.push(`/library/drafts/${r.id}`);
    } catch (e) {
      setNotice({ severity: e.status === 429 ? "info" : "error", text: e.message });
      setBusy(null);
    }
  };

  const t = data?.type;
  const submitButton = (
    <Button variant="contained" disabled={!canSubmit || !!busy} onClick={submit}>
      {busy === "submit" ? "Sending…" : "Get feedback"}
    </Button>
  );

  return (
    <LibraryPage
      tab="materials"
      search={false}
      crumbs={[{ label: "Get feedback on a draft", href: "/library/materials" }, ...(t ? [{ label: t.name }] : [])]}
    >
      {error ? <Alert severity="error">{error}</Alert> : null}
      {!data && !error ? <Skeleton variant="rounded" height={320} /> : null}
      {t ? (
        <>
          <Stack direction={{ xs: "column", md: "row" }} justifyContent="space-between" spacing={2} alignItems={{ md: "flex-start" }}>
            <Stack spacing={0.5}>
              <Typography variant="h3" bold>
                {t.name}
              </Typography>
              {t.shortDescription ? (
                <Typography variant="bodyRegular" lightened>
                  {t.shortDescription}
                </Typography>
              ) : null}
            </Stack>
            <Stack direction="row" spacing={1} sx={{ flexShrink: 0 }}>
              <Button variant="outlined" onClick={() => setGuideOpen(!guideOpen)} aria-expanded={guideOpen}>
                {guideOpen ? "Hide the guide" : "What good looks like"}
              </Button>
              {submitButton}
            </Stack>
          </Stack>
          {guideOpen ? (
            <Card>
              <Markdown text={t.guideMd} />
            </Card>
          ) : null}
          {parentId ? <Alert severity="info">Revising an earlier draft. This review will be linked to it so you can see what changed.</Alert> : null}
          <Box sx={{ display: "grid", gap: 3, gridTemplateColumns: { xs: "1fr", lg: "minmax(0, 1fr) 340px" }, alignItems: "start" }}>
            <Card>
              <Stack spacing={2}>
                <Stack direction="row" alignItems="center" justifyContent="space-between">
                  <Tabs value={mode} onChange={(_e, v) => setMode(v)} sx={{ minHeight: 36, "& .MuiTab-root": { minHeight: 36, textTransform: "none" } }}>
                    <Tab value="write" label="Write here" />
                    <Tab value="upload" label="Upload a file" />
                    <Tab value="link" label="Google Doc link" />
                  </Tabs>
                  {mode === "write" ? (
                    <Typography variant="bodySmall" lightened>
                      {words.toLocaleString()} words{text.length > 30000 ? " · over the limit" : ""}
                    </Typography>
                  ) : null}
                </Stack>
                {mode === "write" ? (
                  <>
                    <TextField
                      multiline
                      minRows={16}
                      fullWidth
                      value={text}
                      onChange={(e) => setText(e.target.value)}
                      placeholder={`Write your ${t.name.toLowerCase()} here, or jot a few notes and press "Draft it for me".`}
                      inputProps={{ "aria-label": "Your draft", spellCheck: true }}
                    />
                    <Stack direction={{ xs: "column", sm: "row" }} spacing={2} alignItems={{ sm: "center" }}>
                      <Button variant="outlined" onClick={draftForMe} disabled={!!busy}>
                        {busy === "draft" ? "Drafting…" : text.trim() ? "Draft it for me from these notes" : "Draft it for me"}
                      </Button>
                      <Typography variant="bodySmall" lightened>
                        {schoolCount ? (
                          `Uses your ${schoolCount} school document${schoolCount === 1 ? "" : "s"} and Wildflower's guidance.`
                        ) : (
                          <>
                            Drafts use placeholders for facts about your school.{" "}
                            <Link href="/library/materials">Share school documents</Link> to fill them in.
                          </>
                        )}
                      </Typography>
                    </Stack>
                  </>
                ) : mode === "upload" ? (
                  <Box
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      const f = e.dataTransfer.files[0];
                      if (f) setFile(f);
                    }}
                    sx={{ border: 2, borderStyle: "dashed", borderColor: "divider", borderRadius: 2, p: 4, textAlign: "center" }}
                  >
                    <Typography variant="bodyRegular">{file ? file.name : "Drop a file here (.docx, .pdf, .pptx, .md, .txt, up to 5 MB)"}</Typography>
                    <Stack direction="row" spacing={1} justifyContent="center" sx={{ mt: 1.5 }}>
                      <Button size="small" variant="outlined" onClick={() => fileRef.current?.click()}>
                        Choose file
                      </Button>
                      {file ? (
                        <Button size="small" onClick={() => setFile(null)}>
                          Remove
                        </Button>
                      ) : null}
                    </Stack>
                    <input ref={fileRef} type="file" accept=".docx,.pdf,.pptx,.md,.txt" style={{ display: "none" }} onChange={(e) => setFile(e.target.files?.[0] || null)} />
                  </Box>
                ) : (
                  <Stack spacing={1}>
                    <TextField
                      size="small"
                      fullWidth
                      label="Google Doc, Sheet or Slides link"
                      value={docUrl}
                      onChange={(e) => setDocUrl(e.target.value)}
                      placeholder="https://docs.google.com/document/d/…"
                    />
                    <Typography variant="bodySmall" lightened>
                      Share it with anyone with the link. The current text is read when you press Get feedback, so keep
                      editing in Google and resubmit when ready.
                    </Typography>
                  </Stack>
                )}
                <TextField
                  size="small"
                  label="Title (optional)"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={`e.g. ${t.name} for Marigold Montessori`}
                  inputProps={{ maxLength: 200 }}
                />
                {notice ? <Alert severity={notice.severity}>{notice.text}</Alert> : null}
                <Stack direction={{ xs: "column", sm: "row" }} spacing={2} justifyContent="space-between" alignItems={{ sm: "center" }}>
                  <Typography variant="bodySmall" lightened>
                    Reviewed by an AI model using Wildflower's guidance{schoolCount ? " and what you shared about your school" : ""}. Takes about a
                    minute.
                  </Typography>
                  {submitButton}
                </Stack>
              </Stack>
            </Card>
            <Stack spacing={3}>
              <Card>
                <Stack spacing={1}>
                  <Typography variant="bodyLarge" bold>
                    Objectives
                  </Typography>
                  <Typography variant="bodySmall" lightened>
                    What the reviewer looks for.
                  </Typography>
                  <Stack component="ol" spacing={1} sx={{ m: 0, pl: 2.5 }}>
                    {(t.rubric || []).map((c) => (
                      <li key={c.criterion}>
                        <Typography variant="bodySmall">
                          <strong>{c.criterion}.</strong> {c.description}
                        </Typography>
                      </li>
                    ))}
                  </Stack>
                </Stack>
              </Card>
              {sug?.items?.length ? (
                <Stack spacing={1.5}>
                  <Typography variant="bodyLarge" bold>
                    Suggested for your school
                  </Typography>
                  <Typography variant="bodySmall" lightened>
                    Picked from what you shared: {sug.basedOn.slice(0, 3).join(", ")}.
                  </Typography>
                  {sug.items.map((r) => (
                    <ItemCard key={r.id} item={r} context={{ from: "type-suggested", type: key }} showWhy={false} />
                  ))}
                </Stack>
              ) : null}
              <Stack spacing={1.5}>
                <Typography variant="bodyLarge" bold>
                  Use these as you write
                </Typography>
                <LibraryFilters ready={ready} />
                {data.resources.length ? (
                  data.resources.map((r) => <ItemCard key={r.id} item={r} context={{ from: "type", type: key }} showWhy={false} />)
                ) : (
                  <Typography variant="bodySmall" lightened>
                    No linked resources with these filters.
                  </Typography>
                )}
              </Stack>
            </Stack>
          </Box>
        </>
      ) : null}
    </LibraryPage>
  );
};

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

export default MaterialType;
