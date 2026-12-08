// EclipSes: docs a user may have gained read access to after a given time.
//
// The client asks for doc timestamps incrementally ("what changed after the
// newest clock I know"), and the server leaves out the docs the user cannot
// read. A doc that was closed to the user when it last changed, and opened to
// them later (a doc grant, a doc policy, a new membership or role), keeps its
// old clock: the incremental answer never lists it again and the client never
// pulls it. The page then opens empty, as "Untitled", until somebody edits it
// and its clock moves. These helpers find those docs so the gateway can list
// them again with their current clock.
import type { PrismaClient } from '@prisma/client';

export type AccessChanges =
  /** membership or workspace default changed: send every doc again */
  | { all: true }
  | { all: false; docIds: string[] };

export async function findAccessChangesSince(
  db: PrismaClient,
  workspaceId: string,
  userId: string,
  after: number
): Promise<AccessChanges> {
  const since = new Date(after);

  const [member, workspacePolicy] = await Promise.all([
    db.workspaceMember.findFirst({
      where: { workspaceId, userId, updatedAt: { gt: since } },
      select: { userId: true },
    }),
    db.$queryRaw<{ found: number }[]>`
      SELECT 1 AS found FROM workspace_access_policies
       WHERE workspace_id = ${workspaceId} AND updated_at > ${since}
       LIMIT 1
    `,
  ]);
  if (member || workspacePolicy.length) return { all: true };

  const rows = await db.$queryRaw<{ docId: string }[]>`
    SELECT doc_id AS "docId" FROM doc_grants
     WHERE workspace_id = ${workspaceId}
       AND principal_type = 'user'
       AND principal_id = ${userId}
       AND updated_at > ${since}
    UNION
    SELECT doc_id AS "docId" FROM doc_access_policies
     WHERE workspace_id = ${workspaceId}
       AND updated_at > ${since}
  `;
  return { all: false, docIds: rows.map(r => r.docId) };
}

/** Current clock of the given docs (same rule as the full timestamp list). */
export async function findDocTimestamps(
  db: PrismaClient,
  workspaceId: string,
  docIds: string[]
): Promise<Record<string, number>> {
  if (!docIds.length) return {};
  const [snapshots, updates] = await Promise.all([
    db.snapshot.findMany({
      where: { workspaceId, id: { in: docIds } },
      select: { id: true, updatedAt: true },
    }),
    db.update.groupBy({
      where: { workspaceId, id: { in: docIds } },
      by: ['id'],
      _max: { createdAt: true },
    }),
  ]);
  const result: Record<string, number> = {};
  for (const s of snapshots) result[s.id] = s.updatedAt.getTime();
  for (const u of updates) {
    if (u._max.createdAt) result[u.id] = u._max.createdAt.getTime();
  }
  return result;
}
