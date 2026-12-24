import { describe, expect, it } from "vitest";

import { uploadPresignRequestSchema } from "@/server/order/order-validation";

const base = { fileSize: 1024 };

describe("upload validation", () => {
  it.each([
    ["application/pdf", "document.pdf"],
    ["image/jpeg", "photo.jpg"],
    ["image/png", "photo.png"],
    ["image/webp", "photo.webp"],
  ])("accepts %s uploads", (fileType, fileName) => {
    expect(
      uploadPresignRequestSchema.safeParse({ ...base, fileType, fileName }).success
    ).toBe(true);
  });

  it.each([
    [
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "document.docx",
    ],
    ["application/msword", "document.doc"],
    ["text/plain", "notes.txt"],
    ["text/csv", "sheet.csv"],
  ])("rejects %s uploads", (fileType, fileName) => {
    expect(
      uploadPresignRequestSchema.safeParse({ ...base, fileType, fileName }).success
    ).toBe(false);
  });
});
