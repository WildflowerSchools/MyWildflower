// Staff: add a resource to the Library. A Google Doc, Sheet or Slides (the usual way: it stays in Google
// and is re-read when it changes), an uploaded file (Office files become Google files), text written here,
// or a series of existing items.
import { useRef, useState } from "react";
import { useRouter } from "next/router";
import { Stack, Alert, Button, TextField, ToggleButtonGroup, ToggleButton, Box } from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Card, Typography } from "@ui";
import StaffPage, { PlacementPicker, useMapChoices } from "@components/library/StaffPage";
import { useLibraryAccess } from "@components/library/LibraryPage";
import { useAction, ItemListBuilder } from "@components/library/StaffKit";
import { libraryForm } from "@lib/library";

const KINDS = [
  ["google", "Google Doc, Sheet or Slides"],
  ["file", "Upload a file"],
  ["text", "Write it here"],
  ["series", "A series"],
];

const NewResource = () => {
  const { ready } = useLibraryAccess();
  const router = useRouter();
  const { subs, stages } = useMapChoices(ready);
  const [kind, setKind] = useState("google");
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [md, setMd] = useState("");
  const [file, setFile] = useState(null);
  const [children, setChildren] = useState([]);
  const [chosen, setChosen] = useState([]);
  const [stageKeys, setStageKeys] = useState([]);
  const fileRef = useRef(null);
  const act = useAction();
  const ok =
    kind === "google" ? /google\.com\//.test(url) : kind === "file" ? !!file : kind === "text" ? !!title.trim() && md.trim().length > 10 : !!title.trim() && children.length > 0;
  const create = () =>
    act.run(async () => {
      const fd = new FormData();
      fd.set("kind", kind);
      if (title.trim()) fd.set("title", title.trim());
      if (desc.trim()) fd.set("description", desc.trim());
      if (kind === "google") fd.set("url", url.trim());
      if (kind === "file" && file) fd.set("file", file);
      if (kind === "text") fd.set("bodyMarkdown", md);
      if (kind === "series") fd.set("childItemIds", JSON.stringify(children.map((c) => c.id)));
      fd.set("subjobKeys", JSON.stringify(chosen));
      fd.set("stages", JSON.stringify(stageKeys));
      const r = await libraryForm("/admin/native", fd);
      router.push(`/library/item/${r.id}`);
    });
  return (
    <StaffPage section="add" title="Add a resource">
      <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", lg: "3fr 2fr" }, alignItems: "start" }}>
        <Card>
          <Stack spacing={2}>
            <ToggleButtonGroup exclusive size="small" value={kind} onChange={(_, v) => v && setKind(v)} sx={{ flexWrap: "wrap" }}>
              {KINDS.map(([k, l]) => (
                <ToggleButton key={k} value={k} sx={{ textTransform: "none" }}>
                  {l}
                </ToggleButton>
              ))}
            </ToggleButtonGroup>
            {kind === "google" ? (
              <>
                <TextField size="small" label="Google link" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://docs.google.com/document/d/…" />
                <Typography variant="bodySmall" lightened>
                  The document stays in Google, and that is where it is edited. Keep it in the Library's shared drive folder, or share it with the Library's service account, so it can be read and refreshed.
                </Typography>
              </>
            ) : null}
            {kind === "file" ? (
              <>
                <Stack spacing={1} alignItems="flex-start" sx={{ p: 2, border: "1px dashed", borderColor: "divider", borderRadius: 1 }}>
                  <Typography variant="bodySmall">{file ? <b>{file.name}</b> : "Word, PowerPoint, Excel, PDF, images or video"}</Typography>
                  <Button size="small" variant="outlined" onClick={() => fileRef.current?.click()}>
                    Choose file
                  </Button>
                  <input ref={fileRef} type="file" hidden onChange={(e) => setFile(e.target.files?.[0] || null)} />
                </Stack>
                <Typography variant="bodySmall" lightened>
                  The file goes into the Library's Drive folder. Word, PowerPoint and Excel files become Google Docs, Slides and Sheets, so editing continues in Google; PDFs and media stay as files.
                </Typography>
              </>
            ) : null}
            {kind === "text" ? (
              <TextField label="Text (Markdown: # headings, **bold**, - lists, links)" multiline minRows={12} value={md} onChange={(e) => setMd(e.target.value)} placeholder="Short guidance, a series introduction, or anything that has no home in Google." />
            ) : null}
            {kind === "series" ? <ItemListBuilder title="Items in this series, in order" ids={children} setIds={setChildren} /> : null}
            {act.error ? <Alert severity="error">Could not add it: {act.error}</Alert> : null}
          </Stack>
        </Card>
        <Card>
          <Stack spacing={2}>
            <TextField size="small" label={`Title${kind === "google" || kind === "file" ? " (optional; the file's own title is used)" : ""}`} value={title} onChange={(e) => setTitle(e.target.value)} inputProps={{ maxLength: 200 }} />
            <TextField size="small" label="One-line description" value={desc} onChange={(e) => setDesc(e.target.value)} inputProps={{ maxLength: 600 }} placeholder="What it is and when to use it" />
            <PlacementPicker subs={subs} chosen={chosen} setChosen={setChosen} stages={stages} stageKeys={stageKeys} setStageKeys={setStageKeys} />
            <Button variant="contained" disabled={!ok || act.busy} onClick={create}>
              {act.busy ? "Adding…" : "Add to the Library"}
            </Button>
          </Stack>
        </Card>
      </Box>
    </StaffPage>
  );
};

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

export default NewResource;
