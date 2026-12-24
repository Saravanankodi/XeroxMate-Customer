import "server-only";

import { S3Client } from "@aws-sdk/client-s3";

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing ${name} environment variable.`);
  }
  return value;
}

let r2Client: S3Client | null = null;

export function getR2BucketName(): string {
  return requiredEnv("R2_BUCKET_NAME");
}

export function getR2Endpoint(): string {
  const explicit = process.env.R2_ENDPOINT?.trim();
  if (explicit) return explicit;
  const accountId = requiredEnv("R2_ACCOUNT_ID");
  return `https://${accountId}.r2.cloudflarestorage.com`;
}

export function getR2Client(): S3Client {
  if (r2Client) return r2Client;

  r2Client = new S3Client({
    region: "auto",
    endpoint: getR2Endpoint(),
    credentials: {
      accessKeyId: requiredEnv("R2_ACCESS_KEY_ID"),
      secretAccessKey: requiredEnv("R2_SECRET_ACCESS_KEY"),
    },
    forcePathStyle: true,
    // Avoid baking an empty-body checksum into presigned PUT URLs; the
    // browser uploads the real file body and its checksum will differ.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });

  return r2Client;
}

export function getPresignExpiresSeconds(): number {
  const raw = process.env.R2_PRESIGN_EXPIRES_SECONDS?.trim();
  const parsed = raw ? Number(raw) : 900;
  if (!Number.isFinite(parsed) || parsed < 60 || parsed > 3600) {
    return 900;
  }
  return Math.floor(parsed);
}
