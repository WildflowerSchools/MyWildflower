import { useEffect, useState } from "react";
import { Alert, Button, Stack } from "@mui/material";
import { libraryRequest } from "@lib/library";

const scripts = new Map();
function script(src) {
  if (!scripts.has(src)) scripts.set(src, new Promise((resolve, reject) => {
    const el = document.createElement("script");
    el.src = src;
    el.onload = () => resolve();
    el.onerror = () => { scripts.delete(src); reject(new Error("Could not load Google Drive.")); };
    document.head.appendChild(el);
  }));
  return scripts.get(src);
}
async function prepare() {
  if (!window.google?.accounts?.oauth2) await script("https://accounts.google.com/gsi/client");
  if (!window.gapi) await script("https://apis.google.com/js/api.js");
  await new Promise((resolve, reject) => window.gapi.load("picker", {
    callback: resolve, onerror: () => reject(new Error("Google Picker unavailable.")),
    timeout: 15000, ontimeout: () => reject(new Error("Google Picker timed out.")),
  }));
}
function selectFile({ client, project, key }) {
  // A short-lived file token stays in this browser. Never store it or send it to the app.
  return new Promise((resolve, reject) => {
    const fail = () => reject(new Error("Google could not open the picker. Check pop-ups or share the file manually."));
    window.google.accounts.oauth2.initTokenClient({
      client_id: client, scope: "https://www.googleapis.com/auth/drive.file",
      include_granted_scopes: false, error_callback: fail,
      callback: result => {
        if (!result.access_token || result.error) return fail();
        try {
          const api = window.google.picker;
          new api.PickerBuilder().setAppId(project).setDeveloperKey(key).setOAuthToken(result.access_token)
            .addView(new api.DocsView().setIncludeFolders(true).setSelectFolderEnabled(false))
            .setCallback(data => {
              if (data.action === api.Action.CANCEL) return resolve(null);
              if (data.action !== api.Action.PICKED) return;
              const doc = data.docs?.[0];
              if (!doc || !/^[a-zA-Z0-9_-]{20,}$/.test(doc.id)) return fail();
              resolve({ id: doc.id, name: doc.name, mime: doc.mimeType, token: result.access_token });
            }).build().setVisible(true);
        } catch { fail(); }
      },
    }).requestAccessToken();
  });
}
const check = async url => (await libraryRequest("/contributions/drive-check", {
  method: "POST", body: JSON.stringify({ url }),
})).accessible;

export default function SourcePicker({ onChoose }) {
  const [config, setConfig] = useState(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  useEffect(() => {
    let live = true;
    libraryRequest("/contributions/drive-config").then(async ({ config: c }) => {
      if (!live) return;
      setConfig(c);
      if (c?.picker) { await prepare(); if (live) setReady(true); }
    }).catch(() => { if (live) setMessage("Drive picker unavailable. Paste a shared link or upload a copy."); });
    return () => { live = false; };
  }, []);
  async function choose() {
    setBusy(true);
    setMessage(null);
    try {
      const file = await selectFile(config.picker);
      if (!file) return;
      const kind = new Map([
        ["application/vnd.google-apps.document", "document"],
        ["application/vnd.google-apps.spreadsheet", "spreadsheets"],
        ["application/vnd.google-apps.presentation", "presentation"],
      ]).get(file.mime);
      const url = kind ? "https://docs.google.com/" + kind + "/d/" + file.id + "/edit" :
        "https://drive.google.com/file/d/" + file.id + "/view";
      let shared = false;
      if (!await check(url)) {
        const base = "https://www.googleapis.com/drive/v3/files/" + file.id;
        const headers = { Authorization: "Bearer " + file.token };
        const meta = await fetch(base + "?supportsAllDrives=true&fields=capabilities(canShare,canDownload),trashed,mimeType", { headers });
        if (!meta.ok) throw new Error("Choose a file you can share.");
        const info = await meta.json();
        if (info.trashed || !info.capabilities?.canShare || !info.capabilities.canDownload ||
            ["application/vnd.google-apps.folder", "application/vnd.google-apps.shortcut"].includes(info.mimeType)) {
          throw new Error("Choose the original file and check that you can share and download it.");
        }
        const list = await fetch(base + "/permissions?supportsAllDrives=true&pageSize=100&fields=nextPageToken,permissions(emailAddress,type)", { headers });
        if (!list.ok) throw new Error("Check sharing manually in Drive. Wisdom couldn't verify the current permissions.");
        const current = await list.json();
        if (current.nextPageToken || !Array.isArray(current.permissions) || current.permissions.some(p =>
          p.type === "user" && (!p.emailAddress || p.emailAddress.toLowerCase() === config.reader.toLowerCase()))) {
          throw new Error("Check existing access in Drive and retry. No sharing changes made.");
        }
        if (!window.confirm("Give Wisdom viewer access to “" + file.name + "” via " + config.reader +
          "? This lets Wisdom read and monitor this file. Sharing takes effect now and remains if you cancel the form. You can remove it in Google Drive.")) return;
        const grant = await fetch(base + "/permissions?supportsAllDrives=true&sendNotificationEmail=false", {
          method: "POST", headers: { ...headers, "Content-Type": "application/json" },
          body: JSON.stringify({ type: "user", role: "reader", emailAddress: config.reader }),
        });
        if (!grant.ok) throw new Error("Google declined sharing. Ask the owner to share this file or upload a copy.");
        shared = true;
        if (!await check(url)) throw new Error("Access was granted but Wisdom could not verify it yet. Check sharing in Drive and retry.");
      }
      onChoose(url);
      setMessage((shared ? "Viewer access granted. " : "") + "Wisdom can read “" + file.name + "”. Submit the form to save the link.");
    } catch (err) { setMessage(err.message || "Check the file in Google Drive and try again."); }
    finally { setBusy(false); }
  }
  return <Stack spacing={1} alignItems="flex-start">
    {ready && <Button type="button" variant="outlined" disabled={busy} onClick={choose}>
      {busy ? "Checking access…" : "Choose from Google Drive"}
    </Button>}
    {config?.reader && <small style={{ overflowWrap: "anywhere" }}>For a private link, share just that file as Viewer with {config.reader}.</small>}
    {message && <Alert severity="info">{message}</Alert>}
  </Stack>;
}
