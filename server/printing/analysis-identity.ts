import "server-only";

import { createHash } from "node:crypto";

/**
 * Document analyses are not persisted. The id is derived deterministically from
 * the verified upload bytes and owner, so it can be recomputed whenever a
 * calculation or order needs the analysis.
 */
export const SCHEMA_VERSION = 1;

function keyFingerprint(fileKey: string): string {
  return createHash("sha256").update(fileKey).digest("hex").slice(0, 16);
}

export function makeAnalysisId(uid: string, contentHash: string, fileKey: string): string {
  const safeUid = uid.replace(/[^A-Za-z0-9_-]/g, "");
  const safeHash = contentHash.replace(/[^a-zA-Z0-9]/g, "");
  return `${safeUid}_${safeHash}_${keyFingerprint(fileKey)}`;
}
