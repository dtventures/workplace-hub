import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { db } from "./db";
import { env } from "./env";
import { canRead } from "./routing";
import { recordEvent, teamOf, type User } from "./repo";
import { saveToMemory } from "./memory";
import type { Visibility } from "./connectors/types";

/**
 * Drive: files people upload to the hub. Bytes are stored on disk (swap for S3/GCS later);
 * metadata plus extracted text go into the context store so search and agents see them.
 */
export const MAX_FILE_BYTES = 25 * 1024 * 1024;
const TEXT_LIKE = /^(text\/|application\/(json|xml|x-yaml|yaml|csv|markdown))/;
const TEXT_EXT = /\.(md|markdown|txt|csv|tsv|json|ya?ml|xml|html?|log|sql|py|ts|tsx|js|jsx|go|rb|java|rs|sh)$/i;

export interface DriveFile {
  id: string;
  owner_id: string;
  owner_name?: string;
  entry_id: string | null;
  team: string;
  visibility: Visibility;
  name: string;
  mime: string;
  size: number;
  sha256: string;
  origin: "upload" | "generated";
  skill_run_id: string | null;
  generated_by: string | null;
  created_at: string;
}

export interface GeneratedFrom {
  skillRunId: string;
  skillName: string;
}

const diskPath = (id: string) => path.resolve(env.filesPath, id);

/** Keep names readable but safe for headers and disk-free display. */
export function cleanName(name: string): string {
  const base = name.replace(/[\\/]/g, "_").replace(/[\u0000-\u001f\u007f"]/g, "").trim();
  return (base || "untitled").slice(0, 200);
}

export function driveLocation(viewer: User, visibility: Visibility, folder = "uploads"): string {
  if (visibility === "org") return `org/drive/${folder}`;
  if (visibility === "team") return `teams/${teamOf(viewer)}/drive/${folder}`;
  return `people/${viewer.handle}/drive/${folder}`;
}

export async function saveFile(
  owner: User,
  file: { name: string; type: string; bytes: Uint8Array },
  visibility: Visibility,
  generated?: GeneratedFrom
): Promise<DriveFile> {
  if (file.bytes.byteLength === 0) throw new Error(`${file.name} is empty`);
  if (file.bytes.byteLength > MAX_FILE_BYTES) throw new Error(`${file.name} is over 25 MB`);
  const id = randomUUID();
  const name = cleanName(file.name);
  const mime = (file.type || "application/octet-stream").slice(0, 100);
  await mkdir(path.resolve(env.filesPath), { recursive: true });
  await writeFile(diskPath(id), file.bytes);
  const sha256 = createHash("sha256").update(file.bytes).digest("hex");
  const text = TEXT_LIKE.test(mime) || TEXT_EXT.test(name) ? Buffer.from(file.bytes.slice(0, 50_000)).toString("utf8") : null;

  const { id: entryId } = saveToMemory(owner, {
    visibility,
    location: driveLocation(owner, visibility, generated ? "generated" : "uploads"),
    source: generated ? "agent" : "person",
    connectorId: "drive",
    externalId: id,
    kind: "file",
    title: name,
    body: text ? text.slice(0, 4000) : `${mime} · ${formatBytes(file.bytes.byteLength)}`,
    url: `/api/v1/files/${id}`,
    author: generated ? `${generated.skillName} skill` : owner.name,
    occurredAt: new Date().toISOString(),
    meta: { fileId: id, size: file.bytes.byteLength, mime, generatedBy: generated?.skillName },
  });
  db.prepare(
    `INSERT INTO files (id, owner_id, entry_id, team, visibility, name, mime, size, sha256, origin, skill_run_id, generated_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    owner.id,
    entryId,
    teamOf(owner),
    visibility,
    name,
    mime,
    file.bytes.byteLength,
    sha256,
    generated ? "generated" : "upload",
    generated?.skillRunId ?? null,
    generated?.skillName ?? null
  );
  recordEvent(
    owner,
    generated ? "drive.generated" : "drive.uploaded",
    { name, visibility, skill: generated?.skillName },
    visibility === "org" ? "org" : "team"
  );
  return getFileRow(id)!;
}

function getFileRow(id: string): DriveFile | undefined {
  return db.prepare("SELECT f.*, u.name AS owner_name FROM files f JOIN users u ON u.id = f.owner_id WHERE f.id = ?").get(id) as
    | DriveFile
    | undefined;
}

export function listFiles(viewer: User, scope?: Visibility): DriveFile[] {
  const rows = db
    .prepare(
      `SELECT f.*, u.name AS owner_name FROM files f JOIN users u ON u.id = f.owner_id
       WHERE (f.visibility = 'org' OR (f.visibility = 'team' AND f.team = ?) OR f.owner_id = ?)
       ORDER BY f.created_at DESC LIMIT 500`
    )
    .all(teamOf(viewer), viewer.id) as unknown as DriveFile[];
  return scope ? rows.filter((f) => f.visibility === scope) : rows;
}

export async function readFileFor(viewer: User, id: string): Promise<{ file: DriveFile; bytes: Buffer } | null> {
  const file = getFileRow(id);
  if (!file || !canRead({ owner_id: file.owner_id, team: file.team, visibility: file.visibility }, { id: viewer.id, team: teamOf(viewer) }))
    return null;
  return { file, bytes: await readFile(diskPath(id)) };
}

export async function deleteFile(owner: User, id: string) {
  const file = getFileRow(id);
  if (!file || file.owner_id !== owner.id) throw new Error("Only the person who uploaded a file can delete it");
  db.prepare("DELETE FROM files WHERE id = ?").run(id);
  if (file.entry_id) db.prepare("DELETE FROM entries WHERE id = ?").run(file.entry_id);
  await unlink(diskPath(id)).catch(() => {});
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function filesForRun(runId: string): DriveFile[] {
  return db.prepare("SELECT f.*, u.name AS owner_name FROM files f JOIN users u ON u.id = f.owner_id WHERE f.skill_run_id = ?").all(runId) as unknown as DriveFile[];
}

/**
 * Results under review are saved in the reviewer's Drive first. Approving hands the files to the
 * person who asked, moving them (and their Memory items) into that person's Generated folder.
 */
export function handOverRunFiles(runId: string, to: User) {
  for (const f of filesForRun(runId)) {
    db.prepare("UPDATE files SET owner_id = ?, team = ?, visibility = 'private' WHERE id = ?").run(to.id, teamOf(to), f.id);
    if (f.entry_id)
      db.prepare("UPDATE entries SET owner_id = ?, team = ?, visibility = 'private', location = ? WHERE id = ?").run(
        to.id,
        teamOf(to),
        driveLocation(to, "private", "generated"),
        f.entry_id
      );
  }
}
