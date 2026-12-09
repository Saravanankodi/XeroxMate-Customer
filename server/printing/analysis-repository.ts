import "server-only";

import { createHash } from "node:crypto";

import { getAdminDb } from "@/server/firebase/admin";
import { PrintingError } from "@/server/printing/errors";
import type {
  CanonicalRenderSource,
  DetectedPaperSize,
  DocumentAnalysis,
  PageAnalysis,
} from "@/server/printing/types";

export const DOCUMENT_ANALYSES_COLLECTION = "documentAnalyses";

const SCHEMA_VERSION = 1;

type AnalysisData = Record<string, unknown>;

function keyFingerprint(fileKey: string): string {
  return createHash("sha256").update(fileKey).digest("hex").slice(0, 16);
}

function analysisDocId(uid: string, contentHash: string, fileKey: string): string {
  const safeUid = uid.replace(/[^A-Za-z0-9_-]/g, "");
  const safeHash = contentHash.replace(/[^a-zA-Z0-9]/g, "");
  return `${safeUid}_${safeHash}_${keyFingerprint(fileKey)}`;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function parsePages(value: unknown): PageAnalysis[] {
  if (!Array.isArray(value)) return [];
  const pages: PageAnalysis[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object") continue;
    const page = entry as Record<string, unknown>;
    pages.push({
      pageNumber: Math.max(1, Math.round(asNumber(page.pageNumber, pages.length + 1))),
      widthPt: asNumber(page.widthPt, 0),
      heightPt: asNumber(page.heightPt, 0),
      widthMm: asNumber(page.widthMm, 0),
      heightMm: asNumber(page.heightMm, 0),
      paperSize: (asString(page.paperSize) || "Custom") as DetectedPaperSize,
      orientation: asString(page.orientation) === "landscape" ? "landscape" : "portrait",
    });
  }
  return pages;
}

function toAnalysis(id: string, data: AnalysisData): DocumentAnalysis {
  return {
    id,
    uid: asString(data.uid),
    fileKey: asString(data.fileKey),
    fileName: asString(data.fileName),
    fileType: asString(data.fileType),
    fileSize: asNumber(data.fileSize, 0),
    contentHash: asString(data.contentHash),
    pageCount: asNumber(data.pageCount, 0),
    pages: parsePages(data.pages),
    detectedPaperSizes: Array.isArray(data.detectedPaperSizes)
      ? (data.detectedPaperSizes.filter((size) => typeof size === "string") as DetectedPaperSize[])
      : [],
    hasMixedSizes: data.hasMixedSizes === true,
    source: (asString(data.source) || "pdf") as CanonicalRenderSource,
    renderer: asString(data.renderer),
    createdAt: asString(data.createdAt) || new Date(0).toISOString(),
    schemaVersion: asNumber(data.schemaVersion, SCHEMA_VERSION),
  };
}

export async function saveDocumentAnalysis(analysis: DocumentAnalysis): Promise<void> {
  const ref = getAdminDb()
    .collection(DOCUMENT_ANALYSES_COLLECTION)
    .doc(analysisDocId(analysis.uid, analysis.contentHash, analysis.fileKey));

  await ref.set({
    uid: analysis.uid,
    fileKey: analysis.fileKey,
    fileName: analysis.fileName,
    fileType: analysis.fileType,
    fileSize: analysis.fileSize,
    contentHash: analysis.contentHash,
    pageCount: analysis.pageCount,
    pages: analysis.pages,
    detectedPaperSizes: analysis.detectedPaperSizes,
    hasMixedSizes: analysis.hasMixedSizes,
    source: analysis.source,
    renderer: analysis.renderer,
    schemaVersion: analysis.schemaVersion,
    createdAt: analysis.createdAt,
  });
}

export async function findDocumentAnalysisByHash(
  uid: string,
  contentHash: string,
  fileKey: string
): Promise<DocumentAnalysis | null> {
  const snapshot = await getAdminDb()
    .collection(DOCUMENT_ANALYSES_COLLECTION)
    .doc(analysisDocId(uid, contentHash, fileKey))
    .get();

  if (!snapshot.exists) return null;
  const analysis = toAnalysis(snapshot.id, (snapshot.data() ?? {}) as AnalysisData);
  return analysis.uid === uid ? analysis : null;
}

export async function getDocumentAnalysisForUser(
  analysisId: string,
  uid: string
): Promise<DocumentAnalysis> {
  const snapshot = await getAdminDb()
    .collection(DOCUMENT_ANALYSES_COLLECTION)
    .doc(analysisId)
    .get();

  if (!snapshot.exists) {
    throw new PrintingError(
      "ANALYSIS_NOT_FOUND",
      "The document analysis could not be found. Please re-upload the file."
    );
  }

  const analysis = toAnalysis(snapshot.id, (snapshot.data() ?? {}) as AnalysisData);
  if (analysis.uid !== uid) {
    throw new PrintingError(
      "ANALYSIS_FORBIDDEN",
      "You do not have access to this document analysis."
    );
  }

  return analysis;
}

export function makeAnalysisId(uid: string, contentHash: string, fileKey: string): string {
  return analysisDocId(uid, contentHash, fileKey);
}

export { SCHEMA_VERSION };
