# Cloudflare R2 CORS (Phase 2 uploads)

Apply this CORS policy to the R2 bucket used by `R2_BUCKET_NAME` (Cloudflare Dashboard: R2 > bucket > Settings > CORS policy, or via S3 `PutBucketCors`).

Replace origins with your real app origins.

```json
[
  {
    "AllowedOrigins": [
      "http://localhost:3000",
      "https://your-production-domain.example"
    ],
    "AllowedMethods": [
      "PUT",
      "GET",
      "HEAD"
    ],
    "AllowedHeaders": [
      "content-type",
      "content-length",
      "x-amz-*"
    ],
    "ExposeHeaders": [
      "ETag"
    ],
    "MaxAgeSeconds": 3600
  }
]
```

Notes:
- Browser uploads use presigned `PUT` directly to R2; `Content-Type` must match the presigned request.
- Keep bucket private (no public bucket access). Downloads/deletes are server-mediated via presigned GET or server delete.
- If using a custom R2 S3 endpoint/domain, include that origin only if needed; normal presigned URLs point to the R2 endpoint.
- For local dev on a different port/origin, add that exact origin.