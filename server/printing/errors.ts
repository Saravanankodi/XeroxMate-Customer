export type PrintingErrorCode =
  | "UNAUTHENTICATED"
  | "UPLOAD_UNVERIFIED"
  | "INVALID_FILE_SIGNATURE"
  | "UNSUPPORTED_DOCUMENT_TYPE"
  | "EMPTY_DOCUMENT"
  | "CORRUPT_PDF"
  | "ENCRYPTED_PDF"
  | "EXCESSIVE_PAGE_COUNT"
  | "LIBREOFFICE_UNAVAILABLE"
  | "CONVERSION_TIMEOUT"
  | "CONVERSION_FAILED"
  | "IMAGE_DECODE_FAILED"
  | "ANALYSIS_NOT_FOUND"
  | "ANALYSIS_FORBIDDEN"
  | "ANALYSIS_MISMATCH"
  | "INVALID_PRINTING_OPTIONS"
  | "PAPER_PRICE_NOT_CONFIGURED"
  | "PAPER_PRICE_INVALID";

const STATUS_BY_CODE: Record<PrintingErrorCode, number> = {
  UNAUTHENTICATED: 401,
  UPLOAD_UNVERIFIED: 400,
  INVALID_FILE_SIGNATURE: 400,
  UNSUPPORTED_DOCUMENT_TYPE: 415,
  EMPTY_DOCUMENT: 422,
  CORRUPT_PDF: 422,
  ENCRYPTED_PDF: 422,
  EXCESSIVE_PAGE_COUNT: 422,
  LIBREOFFICE_UNAVAILABLE: 503,
  CONVERSION_TIMEOUT: 504,
  CONVERSION_FAILED: 422,
  IMAGE_DECODE_FAILED: 422,
  ANALYSIS_NOT_FOUND: 404,
  ANALYSIS_FORBIDDEN: 403,
  ANALYSIS_MISMATCH: 400,
  INVALID_PRINTING_OPTIONS: 400,
  PAPER_PRICE_NOT_CONFIGURED: 503,
  PAPER_PRICE_INVALID: 500,
};

export class PrintingError extends Error {
  readonly code: PrintingErrorCode;
  readonly status: number;

  constructor(code: PrintingErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "PrintingError";
    this.code = code;
    this.status = STATUS_BY_CODE[code];
  }
}

export function isPrintingError(error: unknown): error is PrintingError {
  return error instanceof PrintingError;
}
