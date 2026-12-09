"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  LoaderCircle,
  RefreshCw,
  Trash2,
  Upload,
} from "lucide-react";

import type { UploadedDocumentDraft } from "@/lib/order-draft";

const MAX_FILE_SIZE_BYTES = 200 * 1024 * 1024;

const ACCEPTED_EXTENSIONS = [
  ".pdf",
  ".doc",
  ".docx",
  ".ppt",
  ".pptx",
  ".xls",
  ".xlsx",
  ".txt",
  ".csv",
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
] as const;

const EXTENSION_TO_MIME: Record<string, string> = {
  ".pdf": "application/pdf",
  ".doc": "application/msword",
  ".docx":
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".ppt": "application/vnd.ms-powerpoint",
  ".pptx":
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".xls": "application/vnd.ms-excel",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".txt": "text/plain",
  ".csv": "text/csv",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

type UploadStatus = "uploading" | "verifying" | "uploaded" | "error";

type UploadItem = {
  id: string;
  file: File;
  progress: number;
  status: UploadStatus;
  error?: string;
  document?: UploadedDocumentDraft;
};

type PresignResponse = {
  fileKey: string;
  uploadUrl: string;
  method: "PUT";
  headers: Record<string, string>;
};

type CompleteResponse = {
  ok: true;
  document: UploadedDocumentDraft;
};

export type PendingUploadItem = {
  id: string;
  fileName: string;
  fileSize: number;
  progress: number;
  status: "uploading" | "verifying";
};

type DocumentUploadPanelProps = {
  documents: UploadedDocumentDraft[];
  onDocumentAdded: (document: UploadedDocumentDraft) => void;
  onDocumentRemoved: (fileKey: string) => void;
  onPendingChange?: (items: PendingUploadItem[]) => void;
  maxFiles?: number;
};

function getExtension(name: string) {
  const idx = name.lastIndexOf(".");
  return idx >= 0 ? name.slice(idx).toLowerCase() : "";
}

function resolveMimeType(file: File): string | null {
  const ext = getExtension(file.name);
  const byExt = EXTENSION_TO_MIME[ext];
  if (byExt) return byExt;
  if (file.type && Object.values(EXTENSION_TO_MIME).includes(file.type)) {
    return file.type;
  }
  return null;
}

function formatSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function makeId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

async function readJson<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

type ErrorPayload = { error?: string };

function uploadToR2(
  uploadUrl: string,
  file: File,
  contentType: string,
  onProgress: (progress: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", uploadUrl);
    xhr.setRequestHeader("Content-Type", contentType);
    xhr.upload.onprogress = (event) => {
      if (!event.lengthComputable) return;
      const progress = Math.min(100, Math.round((event.loaded / event.total) * 100));
      onProgress(progress);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(100);
        resolve();
        return;
      }
      reject(new Error("Upload to storage failed. Please retry."));
    };
    xhr.onerror = () => reject(new Error("Network error while uploading file."));
    xhr.onabort = () => reject(new Error("Upload was cancelled."));
    xhr.send(file);
  });
}

export default function DocumentUploadPanel({
  documents,
  onDocumentAdded,
  onDocumentRemoved,
  onPendingChange,
  maxFiles = 10,
}: DocumentUploadPanelProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<UploadItem[]>([]);
  const [globalError, setGlobalError] = useState("");

  useEffect(() => {
    if (!onPendingChange) return;
    const pending = items
      .filter((item) => item.status === "uploading" || item.status === "verifying")
      .map((item) => ({
        id: item.id,
        fileName: item.file.name,
        fileSize: item.file.size,
        progress: item.progress,
        status: item.status as PendingUploadItem["status"],
      }));
    onPendingChange(pending);
  }, [items, onPendingChange]);

  function updateItem(id: string, patch: Partial<UploadItem>) {
    setItems((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }

  function removeItem(id: string) {
    setItems((prev) => prev.filter((item) => item.id !== id));
  }

  async function processUpload(item: UploadItem) {
    const mimeType = resolveMimeType(item.file);
    if (!mimeType) {
      updateItem(item.id, { status: "error", error: "Unsupported file type." });
      return;
    }

    updateItem(item.id, { status: "uploading", progress: 0, error: undefined });

    try {
      const presignRes = await fetch("/api/uploads/presign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileName: item.file.name,
          fileType: mimeType,
          fileSize: item.file.size,
        }),
      });

      if (!presignRes.ok) {
        const payload = await readJson<ErrorPayload>(presignRes).catch(() => ({}) as ErrorPayload);
        throw new Error(payload.error || "Unable to start upload.");
      }

      const presign = await readJson<PresignResponse>(presignRes);

      await uploadToR2(presign.uploadUrl, item.file, mimeType, (progress) => {
        updateItem(item.id, { progress });
      });

      updateItem(item.id, { status: "verifying", progress: 100 });

      const completeRes = await fetch("/api/uploads/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileKey: presign.fileKey,
          fileName: item.file.name,
          fileType: mimeType,
          fileSize: item.file.size,
        }),
      });

      if (!completeRes.ok) {
        const payload = await readJson<ErrorPayload>(completeRes).catch(() => ({}) as ErrorPayload);
        throw new Error(payload.error || "Unable to verify uploaded file.");
      }

      const completed = await readJson<CompleteResponse>(completeRes);
      removeItem(item.id);
      onDocumentAdded(completed.document);
    } catch (error) {
      updateItem(item.id, {
        status: "error",
        error: error instanceof Error ? error.message : "Upload failed. Please retry.",
      });
    }
  }

  function validateAndQueue(files: FileList | File[]) {
    setGlobalError("");
    const selected = Array.from(files);
    if (selected.length === 0) return;

    const remainingSlots = maxFiles - documents.length - items.filter((i) => i.status !== "error").length;
    if (remainingSlots <= 0) {
      setGlobalError(`You can upload up to ${maxFiles} files per order.`);
      return;
    }

    const toQueue = selected.slice(0, remainingSlots);
    if (selected.length > remainingSlots) {
      setGlobalError(`Only ${remainingSlots} more file(s) can be added.`);
    }

    const nextItems: UploadItem[] = [];
    for (const file of toQueue) {
      const ext = getExtension(file.name);
      const mimeType = resolveMimeType(file);
      if (!ACCEPTED_EXTENSIONS.includes(ext as (typeof ACCEPTED_EXTENSIONS)[number]) || !mimeType) {
        nextItems.push({
          id: makeId(),
          file,
          progress: 0,
          status: "error",
          error: "Unsupported file type.",
        });
        continue;
      }
      if (file.size <= 0 || file.size > MAX_FILE_SIZE_BYTES) {
        nextItems.push({
          id: makeId(),
          file,
          progress: 0,
          status: "error",
          error: "File size must be between 1 byte and 200 MB.",
        });
        continue;
      }
      nextItems.push({ id: makeId(), file, progress: 0, status: "uploading" });
    }

    setItems((prev) => [...prev, ...nextItems]);
    for (const item of nextItems) {
      if (item.status === "uploading") {
        void processUpload(item);
      }
    }
  }

  async function removeDocument(doc: UploadedDocumentDraft) {
    onDocumentRemoved(doc.fileKey);
    try {
      await fetch("/api/uploads/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileKey: doc.fileKey }),
      });
    } catch {
      // Best-effort cleanup; unverified/orphan cleanup can be handled later.
    }
  }

  function retry(item: UploadItem) {
    if (item.status !== "error") return;
    const ext = getExtension(item.file.name);
    const mimeType = resolveMimeType(item.file);
    if (!ACCEPTED_EXTENSIONS.includes(ext as (typeof ACCEPTED_EXTENSIONS)[number]) || !mimeType) return;
    if (item.file.size <= 0 || item.file.size > MAX_FILE_SIZE_BYTES) return;
    void processUpload(item);
  }

  function handleDrop(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault();
    validateAndQueue(event.dataTransfer.files);
  }

  const hasVerified = documents.length > 0;

  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 border-t-[3px] border-t-blue-500 bg-white shadow-[0_3px_12px_rgba(15,23,42,0.04)]">
      <div className="p-4 sm:p-5">
        <div className="mb-5 flex items-center justify-between gap-3">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-400 sm:text-sm">
            Uploaded Source
          </h2>
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-medium sm:text-xs ${
              hasVerified ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"
            }`}
          >
            {hasVerified ? <CheckCircle2 size={12} /> : <Upload size={11} />}
            {hasVerified ? `${documents.length} file(s) verified` : "Upload required"}
          </span>
        </div>

        <div
          onDragOver={(event) => event.preventDefault()}
          onDrop={handleDrop}
          className="rounded-xl border border-dashed border-sky-200 bg-sky-50/30 px-4 py-6 text-center transition-colors hover:bg-sky-50/70 sm:px-6 sm:py-7"
        >
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl border border-sky-100 bg-white text-sky-600 shadow-sm">
            <FileText size={23} strokeWidth={1.8} />
          </div>
          <h3 className="text-lg font-bold text-slate-800">
            {hasVerified ? "Add more documents" : "Upload your documents"}
          </h3>
          <p className="mt-1.5 text-sm text-slate-500">
            Choose files or drag and drop here. Files are verified before checkout.
          </p>

          <input
            ref={inputRef}
            type="file"
            multiple
            accept={ACCEPTED_EXTENSIONS.join(",")}
            onChange={(event) => {
              if (event.target.files) validateAndQueue(event.target.files);
              event.target.value = "";
            }}
            className="hidden"
          />

          <div className="mt-5 flex justify-center">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-5 text-xs font-medium text-slate-700 transition hover:border-blue-300 hover:bg-blue-50"
            >
              <Upload size={13} />
              {hasVerified ? "Add Files" : "Choose Files"}
            </button>
          </div>
        </div>

        {globalError && (
          <div role="alert" className="mt-3 flex items-start gap-2 rounded-lg bg-rose-50 p-3 text-[11px] text-rose-700">
            <AlertCircle size={14} className="mt-0.5 shrink-0" />
            <span>{globalError}</span>
          </div>
        )}

        {/* {documents.length > 0 && (
          <div className="mt-5 space-y-2">
            {documents.map((doc, index) => (
              <div key={doc.fileKey} className="flex items-center gap-3 rounded-lg border border-emerald-100 bg-emerald-50/40 p-3">
                <div className="shrink-0 rounded-lg bg-white p-2 text-emerald-600">
                  <FileText size={16} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-slate-800">
                    {index + 1}. {doc.fileName}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {formatSize(doc.fileSize)} • Verified
                  </p>
                </div>
                <CheckCircle2 size={16} className="shrink-0 text-emerald-500" />
                <button
                  type="button"
                  onClick={() => void removeDocument(doc)}
                  aria-label={`Remove ${doc.fileName}`}
                  className="rounded-md p-1.5 text-rose-500 transition hover:bg-rose-50"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        )} */}

        {items.length > 0 && (
          <div className="mt-4 space-y-2">
            {items.map((item) => (
              <div key={item.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-800">{item.file.name}</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {formatSize(item.file.size)}
                      {item.status === "uploading" && ` • Uploading ${item.progress}%`}
                      {item.status === "verifying" && " • Verifying..."}
                      {item.status === "uploaded" && " • Uploaded"}
                      {item.status === "error" && " • Failed"}
                    </p>
                  </div>
                  {item.status === "uploading" || item.status === "verifying" ? (
                    <LoaderCircle size={16} className="shrink-0 animate-spin text-blue-600" />
                  ) : null}
                  {item.status === "error" && (
                    <button
                      type="button"
                      onClick={() => retry(item)}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-50"
                    >
                      <RefreshCw size={12} />
                      Retry
                    </button>
                  )}
                  {(item.status === "error" || item.status === "uploaded") && (
                    <button
                      type="button"
                      onClick={() => removeItem(item.id)}
                      className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100"
                      aria-label={`Dismiss ${item.file.name}`}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
                {(item.status === "uploading" || item.status === "verifying") && (
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200">
                    <div
                      className="h-full rounded-full bg-blue-600 transition-all"
                      style={{ width: `${item.status === "verifying" ? 100 : item.progress}%` }}
                    />
                  </div>
                )}
                {item.error && (
                  <p className="mt-2 text-xs text-rose-600">{item.error}</p>
                )}
              </div>
            ))}
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs text-slate-400">Supported:</span>
          {["PDF", "DOC/DOCX", "PPT/PPTX", "XLS/XLSX", "TXT/CSV", "JPG/PNG/WEBP"].map((format) => (
            <span key={format} className="rounded bg-slate-100 px-1.5 py-1 text-xs font-medium text-slate-500">
              {format}
            </span>
          ))}
          <span className="ml-auto hidden text-xs text-slate-400 sm:block">Max 200 MB each</span>
        </div>
      </div>
    </section>
  );
}
