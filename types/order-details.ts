
export interface OrderDetails {
  id: string;
  createdAt: string;
  status: string;
  paymentStatus: string;
  balance: number;
  total: number;
  documentName: string;
  documentPages: number;
  documentSize: string;
  pickupOtp: string;
  shopName: string;
  shopAddress: string;
  shopPhone: string;
  shopRating: number;
}

export interface PrintSpecification {
  paper: string;
  printType: string;
  sides: string;
  orientation: string;
  copies: number;
  pages: string;
  pageLayout: string;
  binding: string;
  extras: string;
  deliveryOption: string;
}

export interface OrderDocumentDetail {
  id: string;
  fileName: string;
  fileType: string;
  fileSize: number;
  pageCount: number | null;
  printCost: number;
  specification: PrintSpecification;
  /** Presigned/raw file URL when available; actions are disabled otherwise. */
  fileUrl?: string;
}
