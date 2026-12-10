# Office Converter

Self-hosted LibreOffice service that converts Office documents (`.doc`, `.docx`,
`.ppt`, `.pptx`, `.xls`, `.xlsx`) to PDF over HTTP. The Next.js app calls it from
`server/printing/document-renderer.ts` because LibreOffice cannot run inside
Vercel serverless functions.

PDFs, images, and plain text are handled in-app; only Office documents use this
service.

## Run locally

```bash
cd services/office-converter
docker compose up --build
```

The service listens on `http://localhost:8080`.

## API

```
POST /convert
  Content-Type: application/octet-stream
  X-File-Name: report.docx      # used to pick the extension
  X-File-Type: application/vnd.openxmlformats-officedocument.wordprocessingml.document
  Authorization: Bearer <OFFICE_CONVERTER_TOKEN>   # when configured
  body: raw file bytes

200 -> application/pdf
```

`GET /healthz` returns `{ "ok": true }` for health checks.

## Configure the app

Set these environment variables for the Next.js deployment:

| Variable                     | Purpose                                              |
| ---------------------------- | ---------------------------------------------------- |
| `OFFICE_CONVERTER_URL`       | Base URL of this service, e.g. `http://host:8080`.   |
| `OFFICE_CONVERTER_TOKEN`     | Shared bearer token (optional but recommended).      |
| `OFFICE_CONVERTER_TIMEOUT_MS`| Client-side timeout in ms (default `60000`).         |

Service-side variables: `PORT` (default `8080`), `OFFICE_CONVERTER_TOKEN`,
`CONVERT_TIMEOUT_MS` (per-conversion, default `55000`), `MAX_BODY_BYTES`
(default `200MB`).

## Notes

- Conversions are serialized; each run uses a fresh LibreOffice user profile to
  avoid the shared-profile lock that breaks concurrent conversions.
- Deploy with at least ~2 GB memory. On serverless platforms, expose it as a
  long-running container, not a per-request function.
- Install fonts your documents rely on (this image includes DejaVu and
  Liberation) to keep pagination consistent.
