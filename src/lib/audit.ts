import "server-only";
import { db } from "./db";
import { isAdmin, type User } from "./repo";

/**
 * Audit log: one row per meaningful action, with where it came from. Reads (searches, opens) from
 * outside agents are logged too, so admins can see what an MCP client looked at.
 */

export type Via = "web" | "api" | "mcp" | "slack" | "agent" | "system";

export interface AuditRow {
  id: number;
  actor_id: string | null;
  actor_label: string;
  via: Via;
  action: string;
  target: string | null;
  detail: Record<string, unknown>;
  created_at: string;
}

export function audit(actor: User | null, via: Via, action: string, target?: string | null, detail: Record<string, unknown> = {}) {
  db.prepare("INSERT INTO audit_log (actor_id, actor_label, via, action, target, detail) VALUES (?, ?, ?, ?, ?, ?)").run(
    actor?.id ?? null,
    actor?.name ?? "System",
    via,
    action,
    target ?? null,
    JSON.stringify(detail)
  );
}

export function listAudit(viewer: User, { limit = 100, action }: { limit?: number; action?: string } = {}): AuditRow[] {
  if (!isAdmin(viewer)) throw new Error("Only admins can read the audit log");
  const rows = db
    .prepare(`SELECT * FROM audit_log ${action ? "WHERE action LIKE ?" : ""} ORDER BY id DESC LIMIT ?`)
    .all(...(action ? [`${action}%`, limit] : [limit])) as unknown as (Omit<AuditRow, "detail"> & { detail: string })[];
  return rows.map((r) => ({ ...r, detail: JSON.parse(r.detail || "{}") }));
}

export function listMembers(): User[] {
  return db.prepare("SELECT * FROM users ORDER BY access = 'admin' DESC, name").all() as unknown as User[];
}

/** Admins change roles. There is always at least one admin. */
export function setAccess(admin: User, userId: string, access: "admin" | "member") {
  if (!isAdmin(admin)) throw new Error("Only admins can change roles");
  if (access === "member") {
    const others = db.prepare("SELECT COUNT(*) AS n FROM users WHERE access = 'admin' AND id != ?").get(userId) as { n: number };
    if (!others.n) throw new Error("Keep at least one admin");
  }
  db.prepare("UPDATE users SET access = ? WHERE id = ?").run(access, userId);
  audit(admin, "web", "member.role_changed", userId, { access });
}
