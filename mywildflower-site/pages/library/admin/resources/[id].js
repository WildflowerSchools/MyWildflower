// Staff: edit a Library-held resource (one added here, shared by a teacher leader, or imported from
// Connected): title, placement, its text or series, the Google file it reads from, files shown with it,
// and its version history. Curation (Essential, Staff pick, pins, hide) is on the Curation page.
import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import { Stack, Alert, Skeleton, Button, TextField, MenuItem, Box, Table, TableHead, TableBody, TableRow, TableCell } from "@mui/material";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Card, Typography, Link } from "@ui";
import StaffPage, { PlacementPicker, useMapChoices } from "@components/library/StaffPage";
import { useLibraryAccess } from "@components/library/LibraryPage";
import { useStaffGet, useAction, ItemListBuilder } from "@components/library/StaffKit";
import { fullDate } from "@lib/library";
import { staffApi } from "@lib/libraryStaff";

const googleName = (k) => (k === "spreadsheets" ? "Sheet" : k === "presentation" ? "Slides" : k === "document" ? "Doc" : "file");
const kindLine = (it) =>
  it.nativeKind === "google"
    ? `Linked · Google ${googleName(it.googleKind)}`
    : it.nativeKind === "file"
      ? "Held in the Library · File in Drive"
      : it.nativeKind === "text"
        ? "Held in the Library · Written here"
        : "Series";

const EditResource = () => {
  const { ready } = useLibraryAccess();
  const router = useRouter();
  const { id } = router.query;
  const { subs, stages } = useMapChoices(ready);
  const q = useStaffGet(ready && !!id, id ? `/native/${id}` : null);
  const act = useAction();
  const [f, setF] = useState(null);
  const [url, setUrl] = useState("");
  const [note, setNote] = useState(null);
  useEffect(() => {
    if (q.data && !f) {
      const d = q.data;
      setF({ title: d.item.title, desc: d.item.description || "", md: d.item.bodyMarkdown || "", children: d.children, chosen: d.placements.map((p) => p.key), stageKeys: d.stages, lang: d.item.language });
    }
  }, [q.data, f]);
  const reloadAll = async () => {
    setF(null);
    await q.reload();
  };
  const call = (fn, message) =>
    act.run(async () => {
      const r = await fn();
      if (message) setNote(typeof message === "function" ? message(r) : message);
      return r;
    });
  const d = q.data;
  const k = d?.item.nativeKind;
  return (
    <StaffPage section="curation" crumbs={[{ label: "Curation", href: "/library/admin/curation" }, ...(d ? [{ label: d.item.title }] : [])]}>
      {q.error ? <Alert severity="error">{q.error}</Alert> : null}
      {!f && !q.error ? <Skeleton variant="rounded" height={320} /> : null}
      {f && d ? (
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", lg: "3fr 2fr" }, alignItems: "start" }}>
          <Stack spacing={2}>
            <Card>
              <Stack spacing={2}>
                <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" spacing={1}>
                  <Stack spacing={0.25}>
                    <Typography variant="bodySmall" lightened>
                      {kindLine(d.item)} · {d.item.status}
                    </Typography>
                    <Link href={`/library/item/${d.item.id}`}>
                      <Typography variant="h4" bold>
                        {d.item.title}
                      </Typography>
                    </Link>
                  </Stack>
                  {k === "google" || k === "file" ? (
                    <Stack direction="row" spacing={1} alignItems="center">
                      <Button size="small" href={d.item.url} target="_blank" rel="noreferrer">
                        Open in Google
                      </Button>
                      <Button
                        size="small"
                        variant="outlined"
                        disabled={act.busy}
                        onClick={() =>
                          call(
                            () => staffApi.post(`/native/${id}/refresh`),
                            (r) => (r.status === "ok" ? (r.changed ? "Updated from Google." : "Already current.") : `Could not read it (${r.status}).`)
                          ).then(reloadAll)
                        }
                      >
                        Refresh from Google
                      </Button>
                    </Stack>
                  ) : null}
                </Stack>
                {k === "google" ? (
                  <Typography variant="bodySmall" lightened>
                    This resource is its Google file. Edit it in Google; the Library re-reads it when it changes, on the next visit and every night.
                    {d.item.googleKind === "document" ? (
                      <>
                        {" "}
                        To edit it here instead,{" "}
                        <Button
                          size="small"
                          variant="text"
                          disabled={act.busy}
                          onClick={() =>
                            window.confirm(
                              "Hold this in the Library? Its text, tables and pictures come in as a page you edit here. Changes to the Google Doc will no longer appear, and the Google file is left where it is for you to remove."
                            ) &&
                            call(
                              () => staffApi.post(`/native/${id}/detach`),
                              (r) => `Now held in the Library, with ${r.pictures} picture(s) and ${r.tables} table(s). The Google Doc (${r.formerGoogleUrl}) is no longer connected; remove it so there is one copy.`
                            ).then(reloadAll)
                          }
                        >
                          hold it in the Library
                        </Button>
                        .
                      </>
                    ) : null}
                  </Typography>
                ) : null}
                {note ? <Alert severity="success" onClose={() => setNote(null)}>{note}</Alert> : null}
                {act.error ? <Alert severity="error">{act.error}</Alert> : null}
                <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" } }}>
                  <TextField size="small" label="Title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
                  <TextField size="small" label="One-line description" value={f.desc} onChange={(e) => setF({ ...f, desc: e.target.value })} />
                </Box>
                {k === "google" ? <TextField size="small" label="Point at a different Google file (optional)" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Paste a new Google link to replace the current one" /> : null}
                {d.item.importedFrom ? (
                  <Typography variant="bodySmall" lightened>
                    Imported from Connected ({d.item.importedFrom.kind} {d.item.importedFrom.sourceId}){d.item.importedAt ? ` on ${fullDate(d.item.importedAt)}` : ""}. Its files are in the Library's Drive folder under "Connected import".
                  </Typography>
                ) : null}
                {d.item.introHtml ? (
                  <Stack spacing={0.5}>
                    <Stack direction="row" justifyContent="space-between" alignItems="center">
                      <Typography variant="bodySmall" bold>
                        Intro shown above the content{d.item.importedFrom ? " (the post's own words from Connected)" : ""}
                      </Typography>
                      <Button
                        size="small"
                        color="error"
                        onClick={() => window.confirm("Remove the intro? The files and the main content stay.") && call(() => staffApi.patch(`/native/${id}`, { introHtml: null })).then(reloadAll)}
                      >
                        Remove intro
                      </Button>
                    </Stack>
                    <Box sx={{ border: 1, borderColor: "divider", borderRadius: 1, px: 1.5, py: 1, maxHeight: 240, overflow: "auto", fontSize: 14 }} dangerouslySetInnerHTML={{ __html: d.item.introHtml }} />
                  </Stack>
                ) : null}
                {k === "text" ? (
                  <>
                    <TextField label="Text (Markdown; tables as | a | b | rows, pictures as ![description](address))" multiline minRows={14} value={f.md} onChange={(e) => setF({ ...f, md: e.target.value })} />
                    <Typography variant="bodySmall" lightened>
                      This page is the record: what you save here is what readers see. To edit it in Google instead,{" "}
                      <Button
                        size="small"
                        variant="text"
                        disabled={act.busy}
                        onClick={() =>
                          window.confirm("Turn this page into a Google Doc? The intro and text move into a new Doc in the Library folder, and this item then reads from it. From then on you edit it in Google, not here.") &&
                          call(() => staffApi.post(`/native/${id}/to-google`), "Now a Google Doc. Edit it in Google from here on.").then(reloadAll)
                        }
                      >
                        turn it into a Google Doc
                      </Button>
                      .
                    </Typography>
                  </>
                ) : null}
                {d.item.nativeAttachments?.length ? (
                  <Stack spacing={0.5}>
                    <Typography variant="bodySmall" bold>
                      Files shown with this item
                    </Typography>
                    {d.item.nativeAttachments.map((a) => (
                      <Stack key={a.driveId} direction="row" spacing={1} alignItems="center">
                        <Box sx={{ flex: 1 }}>
                          <a href={`/library-api/files/native/${a.driveId}`} target="_blank" rel="noreferrer">
                            <Typography variant="bodySmall">{a.name}</Typography>
                          </a>
                        </Box>
                        <Typography variant="bodySmall" lightened>
                          {a.kind}
                          {a.bytes ? ` · ${(a.bytes / 1024 / 1024).toFixed(1)} MB` : ""}
                        </Typography>
                        <Button
                          size="small"
                          color="error"
                          onClick={() => window.confirm(`Stop showing ${a.name} with this item? The file stays in Drive.`) && call(() => staffApi.patch(`/native/${id}`, { removeAttachment: a.driveId })).then(reloadAll)}
                        >
                          Remove
                        </Button>
                      </Stack>
                    ))}
                  </Stack>
                ) : null}
                {k === "series" ? <ItemListBuilder title="Items in this series, in order" ids={f.children} setIds={(children) => setF({ ...f, children })} /> : null}
                <TextField size="small" select label="Language" value={f.lang} onChange={(e) => setF({ ...f, lang: e.target.value })} sx={{ maxWidth: 240 }}>
                  <MenuItem value="en">English</MenuItem>
                  <MenuItem value="es">Spanish</MenuItem>
                  <MenuItem value="unknown">Unknown</MenuItem>
                </TextField>
                <Stack direction="row" justifyContent="space-between">
                  <Button
                    color="error"
                    variant="outlined"
                    disabled={act.busy}
                    onClick={() =>
                      window.confirm("Remove this resource from the Library? The Google file is not touched.") &&
                      call(() => staffApi.del(`/native/${id}`)).then(() => router.push("/library/admin/curation"))
                    }
                  >
                    Remove
                  </Button>
                  <Button
                    variant="contained"
                    disabled={act.busy}
                    onClick={() =>
                      call(
                        () =>
                          staffApi.patch(`/native/${id}`, {
                            title: f.title,
                            description: f.desc || null,
                            bodyMarkdown: k === "text" ? f.md : undefined,
                            childItemIds: k === "series" ? f.children.map((c) => c.id) : undefined,
                            url: url.trim() || undefined,
                            subjobKeys: f.chosen,
                            stages: f.stageKeys,
                            language: f.lang,
                          }),
                        "Saved."
                      ).then(() => {
                        setUrl("");
                        return reloadAll();
                      })
                    }
                  >
                    {act.busy ? "Saving…" : "Save"}
                  </Button>
                </Stack>
              </Stack>
            </Card>
            <Card>
              <Stack spacing={1}>
                <Typography variant="h4" bold>
                  Versions
                </Typography>
                <Typography variant="bodySmall" lightened>
                  A snapshot is kept each time the content changes, so an overwritten document can be brought back. Restoring a Google file makes a new Google Doc from the snapshot and points this item at it; the current file is left as it is.
                </Typography>
                {d.versions.length ? (
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>Version</TableCell>
                        <TableCell>Saved</TableCell>
                        <TableCell>By</TableCell>
                        <TableCell>Size</TableCell>
                        <TableCell />
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {d.versions.map((v) => (
                        <TableRow key={v.id}>
                          <TableCell>v{v.version}</TableCell>
                          <TableCell>
                            <Typography variant="bodySmall">
                              {fullDate(v.createdAt)}
                              {v.sourceModifiedAt ? ` · edited in Google ${fullDate(v.sourceModifiedAt)}` : ""}
                            </Typography>
                          </TableCell>
                          <TableCell>
                            <Typography variant="bodySmall">{v.createdBy || "—"}</Typography>
                          </TableCell>
                          <TableCell>
                            <Typography variant="bodySmall">{Number(v.chars).toLocaleString()} characters</Typography>
                          </TableCell>
                          <TableCell>
                            {d.versions[0]?.id !== v.id && (k === "text" || k === "google") ? (
                              <Button
                                size="small"
                                disabled={act.busy}
                                onClick={() => window.confirm(`Restore version ${v.version}?`) && call(() => staffApi.post(`/native/${id}/versions/${v.version}/restore`), `Restored version ${v.version}.`).then(reloadAll)}
                              >
                                Restore
                              </Button>
                            ) : null}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                ) : (
                  <Typography variant="bodySmall" lightened>
                    No snapshots yet.
                  </Typography>
                )}
              </Stack>
            </Card>
          </Stack>
          <Card>
            <Stack spacing={2}>
              <PlacementPicker subs={subs} chosen={f.chosen} setChosen={(chosen) => setF({ ...f, chosen })} stages={stages} stageKeys={f.stageKeys} setStageKeys={(stageKeys) => setF({ ...f, stageKeys })} />
              <Typography variant="bodySmall" lightened>
                Placement and stages are saved with Save. Curation (Essential, Staff pick, pins, hide) is on the <Link href="/library/admin/curation">Curation page</Link>, like every other item.
              </Typography>
            </Stack>
          </Card>
        </Box>
      ) : null}
    </StaffPage>
  );
};

export async function getServerSideProps({ locale }) {
  return { props: { ...(await serverSideTranslations(locale, ["common"])) } };
}

export default EditResource;
