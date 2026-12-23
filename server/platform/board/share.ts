// Sharing one of the board's documents with the whole network, through the Library. It goes up straight away and is
// also put in the Library's staff queue, to be looked over while it is up. The Library is a separate part of the app
// that may be off, so the host hands its functions in (setLibrarySharing); without them nothing here offers to share.

import { DOCUMENT_KINDS, type DocumentKind } from "@shared/board/content";
import * as svc from "./service";
import { BoardError, type Actor } from "./service";

export interface LibrarySharing {
  /** Whether this person has the Library. */
  available(email: string): Promise<boolean>;
  /** Publishes the document as this person's. Throws with a message for them, or answers null when they don't have the Library. */
  publish(email: string, doc: { url: string; title: string; description: string | null; subjobKey: string; materialTypeKey: string | null; note: string }): Promise<{ id: string } | null>;
  withdraw(id: string, by: string): Promise<void>;
  status(ids: string[]): Promise<Record<string, { status: string; note: string | null }>>;
}
let library: LibrarySharing | null = null;
export const setLibrarySharing = (l: LibrarySharing | null) => { library = l; };

/** Where on the Library's map each kind of document goes. Staff can move it. */
const PLACE: Partial<Record<DocumentKind, string>> = { policy: "board.policies", minutes: "board.meetings" };

const itemPath = (id: string) => `/library/item/${id}`;
type Doc = Awaited<ReturnType<typeof svc.listDocuments>>["documents"][number];
const shown = (d: Doc, now: Record<string, { status: string; note: string | null }>) => {
  const s = d.libraryItemId ? now[d.libraryItemId] : undefined;
  const { libraryItemId: _id, sharedAt, ...rest } = d;
  return { ...rest, shared: !s ? null : s.status === "published" ? { state: "live" as const, path: itemPath(d.libraryItemId!), at: sharedAt } : s.status === "declined" ? { state: "taken_down" as const, note: s.note } : null };
};

export async function listDocuments(a: Actor, boardId: string) {
  const r = await svc.listDocuments(a.userId, boardId);
  const ids = r.documents.map((d) => d.libraryItemId).filter((x): x is string => !!x);
  // The Library being slow or down must not take the board's own list with it.
  const [now, canShare] = library
    ? await Promise.all([library.status(ids), library.available(a.email)]).catch((e) => { console.error("board: the Library could not be asked about shared documents:", e?.message ?? e); return [{}, false] as const; })
    : [{}, false] as const;
  return { ...r, documents: r.documents.map((d) => shown(d, now)), canShare };
}

/** What sharing would do, in the words the person sees first. Checks they may share it; changes nothing. */
export async function sharePreview(a: Actor, boardId: string, docId: string) {
  const { doc, boardName } = await svc.documentForSharing(a, boardId, docId);
  if (!library || !(await library.available(a.email))) throw new BoardError(400, "Sharing needs the Library, which isn't turned on for you yet.");
  const now = doc.libraryItemId ? (await library.status([doc.libraryItemId]))[doc.libraryItemId] : undefined;
  if (now?.status === "published") throw new BoardError(400, "This document is already shared with the network.");
  if (now?.status === "declined") throw new BoardError(400, `Wildflower staff took this document out of the Library${now.note ? `: ${now.note}` : "."} Talk to them before sharing it again.`);
  return { doc, boardName, document: doc.title, link: doc.url, who_will_see_it: "Everyone who uses the Library, at every Wildflower school, straight away, with your name and the board's name. Wildflower staff look it over afterwards. Later changes to the Google file show in the Library too." };
}

export async function shareDocument(a: Actor, boardId: string, docId: string) {
  const { doc, boardName } = await sharePreview(a, boardId, docId);
  const kind = doc.kind as DocumentKind;
  let made: { id: string } | null;
  try {
    made = await library!.publish(a.email, {
      url: doc.url, title: doc.title,
      description: `${kind === "other" ? "A board document" : DOCUMENT_KINDS[kind]} from ${boardName}.`,
      subjobKey: PLACE[kind] ?? "board.intro", materialTypeKey: kind === "minutes" ? "board_minutes" : null,
      note: `Shared from the board documents of ${boardName}.`,
    });
  } catch (e: any) { throw new BoardError(400, e?.message || "The document could not be shared just now."); }
  if (!made) throw new BoardError(400, "Sharing needs the Library, which isn't turned on for you yet.");
  try { await svc.markDocumentShared(a, boardId, docId, doc.libraryItemId, made.id); }
  catch (e) { await library!.withdraw(made.id, a.email); throw e; }
  return { shared: true, path: itemPath(made.id) };
}

export async function unshareDocument(a: Actor, boardId: string, docId: string) {
  const { doc } = await svc.documentForSharing(a, boardId, docId);
  if (doc.libraryItemId) {
    if (!library) throw new BoardError(503, "The Library isn't available just now. Try again in a few minutes.");
    await library.withdraw(doc.libraryItemId, a.email);
    await svc.markDocumentUnshared(a, boardId, docId);
  }
  return { shared: false };
}

/** Taking a document off the board's list also stops sharing it. */
export async function deleteDocument(a: Actor, boardId: string, docId: string) {
  await unshareDocument(a, boardId, docId);
  return svc.deleteDocument(a, boardId, docId);
}
