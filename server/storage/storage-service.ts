import "server-only";

import { randomUUID } from "node:crypto";

import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

import {
  ALLOWED_UPLOAD_MIME_TYPES,
  MAX_UPLOAD_FILE_SIZE_BYTES,
  type AllowedUploadMimeType,
} from "@/server/order/order-validation";
import {
  getPresignExpiresSeconds,
  getR2BucketName,
  getR2Client,
} from "@/server/storage/r2-client";

export type VerifiedUploadObject = {
  fileKey: string;
  fileName: string;
  fileType: AllowedUploadMimeType;
  fileSize: number;
  etag: string | null;
};

const UPLOAD_KEY_PREFIX = "customers";

function sanitizeFileName(name: string): string {
  const base = name.replace(/[<>:"/\\|?*\u0000-\u001F]/g, " ").trim();
  const collapsed = base.replace(/\s+/g, " ").slice(0, 180);
  return collapsed || "document";
}

function extensionForMimeType(mimeType: AllowedUploadMimeType): string {
  switch (mimeType) {
    case "application/pdf":
      return ".pdf";
    case "application/msword":
      return ".doc";
    case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
      return ".docx";
    case "application/vnd.ms-powerpoint":
      return ".ppt";
    case "application/vnd.openxmlformats-officedocument.presentationml.presentation":
      return ".pptx";
    case "application/vnd.ms-excel":
      return ".xls";
    case "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
      return ".xlsx";
    case "text/plain":
      return ".txt";
    case "text/csv":
      return ".csv";
    case "image/jpeg":
      return ".jpg";
    case "image/png":
      return ".png";
    case "image/webp":
      return ".webp";
    default: {
      const _exhaustive: never = mimeType;
      return _exhaustive;
    }
  }
}

export function isAllowedUploadMimeType(
  value: string
): value is AllowedUploadMimeType {
  return (ALLOWED_UPLOAD_MIME_TYPES as readonly string[]).includes(value);
}

export function getUploadKeyPrefixForUser(uid: string): string {
  const safeUid = uid.replace(/[^A-Za-z0-9_-]/g, "");
  if (!safeUid) {
    throw new Error("Invalid user id.");
  }
  return `${UPLOAD_KEY_PREFIX}/${safeUid}/uploads/`;
}

export function createUploadObjectKey(
  uid: string,
  fileName: string,
  fileType: AllowedUploadMimeType
): string {
  const prefix = getUploadKeyPrefixForUser(uid);
  const ext = extensionForMimeType(fileType);
  const safeName = sanitizeFileName(fileName)
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 120);
  const namePart = safeName.endsWith(ext) ? safeName : `${safeName}${ext}`;
  return `${prefix}${Date.now()}-${randomUUID()}-${namePart}`;
}

export function assertObjectKeyOwnedByUser(fileKey: string, uid: string): void {
  const prefix = getUploadKeyPrefixForUser(uid);
  if (!fileKey.startsWith(prefix)) {
    throw new Error("Upload key does not belong to the authenticated user.");
  }
  if (fileKey.includes("..")) {
    throw new Error("Invalid upload key.");
  }
}

export async function createPresignedUploadUrl(params: {
  uid: string;
  fileName: string;
  fileType: AllowedUploadMimeType;
  fileSize: number;
}): Promise<{
  fileKey: string;
  uploadUrl: string;
  expiresInSeconds: number;
  method: "PUT";
  headers: Record<string, string>;
}> {
  if (!isAllowedUploadMimeType(params.fileType)) {
    throw new Error("Unsupported file type.");
  }
  if (params.fileSize <= 0 || params.fileSize > MAX_UPLOAD_FILE_SIZE_BYTES) {
    throw new Error("Invalid file size.");
  }

  const fileKey = createUploadObjectKey(params.uid, params.fileName, params.fileType);
  const expiresInSeconds = getPresignExpiresSeconds();
  const command = new PutObjectCommand({
    Bucket: getR2BucketName(),
    Key: fileKey,
    ContentType: params.fileType,
  });

  const uploadUrl = await getSignedUrl(getR2Client(), command, {
    expiresIn: expiresInSeconds,
  });

  return {
    fileKey,
    uploadUrl,
    expiresInSeconds,
    method: "PUT",
    headers: {
      "Content-Type": params.fileType,
    },
  };
}

export async function verifyUploadedObject(params: {
  uid: string;
  fileKey: string;
  fileName: string;
  fileType: AllowedUploadMimeType;
  fileSize: number;
}): Promise<VerifiedUploadObject> {
  assertObjectKeyOwnedByUser(params.fileKey, params.uid);
  if (!isAllowedUploadMimeType(params.fileType)) {
    throw new Error("Unsupported file type.");
  }

  const head = await getR2Client().send(
    new HeadObjectCommand({
      Bucket: getR2BucketName(),
      Key: params.fileKey,
    })
  );

  const storedSize = head.ContentLength ?? -1;
  const storedType = head.ContentType?.trim().toLowerCase() ?? "";

  if (storedSize !== params.fileSize) {
    throw new Error("Uploaded file size does not match the verified object.");
  }
  if (storedSize <= 0 || storedSize > MAX_UPLOAD_FILE_SIZE_BYTES) {
    throw new Error("Uploaded file size is invalid.");
  }
  if (storedType !== params.fileType.toLowerCase()) {
    throw new Error("Uploaded file type does not match the verified object.");
  }

  return {
    fileKey: params.fileKey,
    fileName: sanitizeFileName(params.fileName),
    fileType: params.fileType,
    fileSize: storedSize,
    etag: head.ETag ?? null,
  };
}

export async function getUploadedObjectBytes(params: {
  uid: string;
  fileKey: string;
}): Promise<Uint8Array> {
  assertObjectKeyOwnedByUser(params.fileKey, params.uid);

  const object = await getR2Client().send(
    new GetObjectCommand({
      Bucket: getR2BucketName(),
      Key: params.fileKey,
    })
  );

  if (!object.Body) {
    throw new Error("Uploaded object has no body.");
  }

  return object.Body.transformToByteArray();
}

export async function createPresignedDownloadUrl(params: {
  uid: string;
  fileKey: string;
  fileName?: string;
  expiresInSeconds?: number;
}): Promise<{ downloadUrl: string; expiresInSeconds: number }> {
  assertObjectKeyOwnedByUser(params.fileKey, params.uid);

  // Verify object exists before issuing a download URL.
  await getR2Client().send(
    new HeadObjectCommand({
      Bucket: getR2BucketName(),
      Key: params.fileKey,
    })
  );

  const expiresInSeconds = Math.min(
    Math.max(params.expiresInSeconds ?? 300, 60),
    3600
  );

  const command = new GetObjectCommand({
    Bucket: getR2BucketName(),
    Key: params.fileKey,
    ...(params.fileName
      ? {
          ResponseContentDisposition: `attachment; filename="${sanitizeFileName(params.fileName).replace(/"/g, "")}"`,
        }
      : {}),
  });

  const downloadUrl = await getSignedUrl(getR2Client(), command, {
    expiresIn: expiresInSeconds,
  });

  return { downloadUrl, expiresInSeconds };
}

export async function deleteUploadedObject(params: {
  uid: string;
  fileKey: string;
}): Promise<void> {
  assertObjectKeyOwnedByUser(params.fileKey, params.uid);
  await getR2Client().send(
    new DeleteObjectCommand({
      Bucket: getR2BucketName(),
      Key: params.fileKey,
    })
  );
}
