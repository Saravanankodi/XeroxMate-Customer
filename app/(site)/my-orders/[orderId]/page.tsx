"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Plus, RefreshCw } from "lucide-react";

import OrderStatusCard from "@/components/order-details/OrderStatusCard";
import SpoolerTimeline from "@/components/order-details/SpoolerTimeline";
import OrderDocumentPanel from "@/components/order-details/OrderDocumentPanel";
import PickupTokenCard from "@/components/order-details/PickupTokenCard";
import PaymentBreakdown from "@/components/order-details/PaymentBreakdown";
import ReviewPanel from "@/components/order-details/ReviewPanel";
import AssignedPrintShop from "@/components/order-details/AssignedPrintShop";

import type {
  OrderDetails,
  OrderDocumentDetail,
  PrintSpecification as PrintSpecificationType,
} from "@/types/order-details";
import {
  type ApiOrder,
  type ApiOrderDocument,
  OrdersApiError,
  cancelOrderApi,
  fetchOrderDetail,
  paymentStatusLabel,
} from "@/lib/orders-api";

const stageByStatus: Record<string, number> = {
  pending_payment: 0,
  payment_failed: 0,
  placed: 0,
  awaiting_acceptance: 0,
  accepted: 1,
  confirmed: 1,
  processing: 2,
  printing: 2,
  in_progress: 2,
  ready: 4,
  ready_for_pickup: 4,
  out_for_delivery: 4,
  handed_over: 5,
  delivered: 5,
  completed: 5,
  rejected: 0,
  cancelled: 0,
  canceled: 0,
};

const labelByStatus: Record<string, string> = {
  pending_payment: "Awaiting Payment",
  payment_failed: "Payment Failed",
  placed: "New Order - Placed",
  awaiting_acceptance: "New Order - Awaiting Acceptance",
  accepted: "Accepted - Queued",
  confirmed: "Confirmed - Queued",
  processing: "Processing - Printing",
  printing: "Printing in Progress",
  in_progress: "Printing in Progress",
  ready: "Ready for Pickup",
  ready_for_pickup: "Ready for Pickup",
  out_for_delivery: "Out for Delivery",
  handed_over: "Handed Over",
  delivered: "Delivered",
  completed: "Completed",
  rejected: "Rejected",
  cancelled: "Cancelled",
  canceled: "Cancelled",
};

const INACTIVE_STATUSES = new Set(["rejected", "cancelled", "canceled"]);

const IST_OFFSET = 5.5 * 60 * 60 * 1000;

function toIstParts(value?: string) {
  if (!value) return null;

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;

  const ist = new Date(date.getTime() + IST_OFFSET);

  return {
    day: String(ist.getUTCDate()).padStart(2, "0"),
    month: String(ist.getUTCMonth() + 1).padStart(2, "0"),
    year: ist.getUTCFullYear(),
    minutes: String(ist.getUTCMinutes()).padStart(2, "0"),
    seconds: String(ist.getUTCSeconds()).padStart(2, "0"),
    hours24: ist.getUTCHours(),
  };
}

function formatDate(value?: string) {
  const parts = toIstParts(value);
  if (!parts) return value ?? "Not available";

  const period = parts.hours24 >= 12 ? "pm" : "am";
  const hours = parts.hours24 % 12 || 12;

  return `${parts.day}/${parts.month}/${parts.year}, ${hours}:${parts.minutes} ${period}`;
}

function formatShortDate(value?: string) {
  const parts = toIstParts(value);
  if (!parts) return value ?? "Just now";

  const period = parts.hours24 >= 12 ? "pm" : "am";
  const hours = parts.hours24 % 12 || 12;

  return `${parts.day}/${parts.month}, ${hours}:${parts.minutes} ${period}`;
}

function formatFileSize(bytes?: number) {
  if (!bytes || bytes <= 0) return "-";
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function mapDocumentSpecification(
  settings: ApiOrderDocument["settings"] | undefined,
  fulfillmentMode: ApiOrder["fulfillmentMode"]
): PrintSpecificationType {
  return {
    paper: settings?.paper ?? "A4 Paper",
    printType: settings?.color ?? "Black & White",
    sides: settings?.sides ?? "Front Only",
    orientation: settings?.orientation ?? "Portrait",
    copies: settings?.quantity ?? 1,
    pages: settings?.pageRange ?? "All pages",
    pageLayout: settings?.layout ?? "1 Page / Sheet",
    binding: settings?.binding ?? "None",
    extras: settings?.finishing ?? "None",
    deliveryOption: fulfillmentMode === "delivery" ? "Delivery" : "Pickup",
  };
}

function OrderDetailsContent() {
  const params = useParams<{ orderId: string }>();
  const orderId = params.orderId;

  const [orderData, setOrderData] = useState<ApiOrder | null>(null);
  const [documents, setDocuments] = useState<ApiOrderDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [reviewSubmitted, setReviewSubmitted] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function loadOrder() {
      try {
        const result = await fetchOrderDetail(orderId);
        if (cancelled) return;
        setOrderData(result.order);
        setDocuments(result.documents);
        setReviewSubmitted(Boolean(result.order.review));
        setError(null);
      } catch (err) {
        if (cancelled) return;
        if (err instanceof OrdersApiError && err.status === 401) {
          setError("Please sign in to view this order.");
        } else if (err instanceof OrdersApiError && err.status === 404) {
          setError("Order not found.");
        } else {
          setError(err instanceof Error ? err.message : "Unable to load order.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadOrder();

    return () => {
      cancelled = true;
    };
  }, [orderId, refreshKey]);

  function refreshOrder() {
    setRefreshKey((key) => key + 1);
  }

  if (loading) {
    return (
      <div className="flex flex-1 flex-col bg-[#FAF8FF] text-slate-800">
        <main className="mx-auto w-full max-w-screen flex-1 space-y-3 px-4 py-3 sm:py-6 sm:px-6 lg:px-8">
          <div className="h-8 w-48 animate-pulse rounded bg-slate-200" />
          <div className="mt-6 h-32 animate-pulse rounded-xl bg-white" />
          <div className="mt-5 h-64 animate-pulse rounded-xl bg-white" />
        </main>
      </div>
    );
  }

  if (error || !orderData) {
    return (
      <div className="flex flex-1 flex-col bg-[#FAF8FF] text-slate-800">
        <main className="mx-auto w-full max-w-screen flex-1 px-4 py-10 sm:px-6 lg:px-8">
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center shadow-sm">
            <p className="font-semibold text-slate-800">
              {error ?? "Order not found."}
            </p>
            <Link
              href="/my-orders"
              className="mt-4 inline-flex items-center justify-center rounded-lg bg-[#0072E4] px-4 py-2 text-sm font-semibold text-white transition hover:brightness-105"
            >
              Back to My Orders
            </Link>
          </div>
        </main>
      </div>
    );
  }

  const rawStatus = String(orderData.orderStatus ?? "").toLowerCase();
  const isInactive = INACTIVE_STATUSES.has(rawStatus);
  const isCancelled = rawStatus === "cancelled" || rawStatus === "canceled";
  const isRejected = rawStatus === "rejected";

  const fulfillmentStep =
    typeof orderData.fulfillmentStep === "number"
      ? Math.max(0, Math.min(5, orderData.fulfillmentStep))
      : null;

  const currentStage = isInactive
    ? 0
    : (fulfillmentStep ?? stageByStatus[rawStatus] ?? 0);
 const reviewUnlocked = rawStatus === "completed";

  const total = orderData.totalAmount ?? 0;
  const balance = orderData.balanceDue ?? 0;
  const printingCost = orderData.pricing?.printingCost ?? total;
  const deliveryFee = orderData.pricing?.deliveryFee ?? 0;
  const wrapperFee = orderData.pricing?.wrapperFee ?? 0;
  const platformFee = orderData.pricing?.platformFee ?? 0;
  const primaryDoc = documents[0];

  const documentName =
    documents.length > 1
      ? `${documents.length} documents`
      : (primaryDoc?.fileName ?? "Document.pdf");
  const documentPages =
    documents.reduce((sum, doc) => sum + (doc.pageCount ?? 0), 0) ||
    orderData.documentCount;
  const documentSize = formatFileSize(primaryDoc?.fileSize);

  const statusLabel = isRejected
    ? "Rejected"
    : isCancelled
      ? "Cancelled"
      : (labelByStatus[rawStatus] ??
        "New Order - Awaiting Acceptance");

  const fulfillmentTimestamps = orderData.fulfillmentTimestamps ?? {};
  const stageKey = String(Math.min(currentStage, 4));
  const timelineUpdatedAt = formatShortDate(
    fulfillmentTimestamps[stageKey] ??
      orderData.updatedAt ??
      orderData.createdAt ??
      undefined
  );

  const order: OrderDetails = {
    id: orderData.orderCode || orderData.id,
    createdAt: formatDate(orderData.createdAt ?? undefined),
    status: statusLabel,
    paymentStatus: paymentStatusLabel(orderData.paymentStatus, balance),
    balance,
    total,
    documentName,
    documentPages,
    documentSize,
    pickupOtp: orderData.pickupPin ?? "----",
    shopName: orderData.shop?.name || "Print Shop",
    shopAddress: orderData.shop?.address || "Address unavailable",
    shopPhone: orderData.shop?.contactPhone || "",
    shopRating: 5,
  };

  const documentDetails: OrderDocumentDetail[] = documents.map((doc) => ({
    id: doc.id,
    fileName: doc.fileName || "Document.pdf",
    fileType: doc.fileType || "application/pdf",
    fileSize: doc.fileSize ?? 0,
    pageCount: doc.pageCount,
    printCost: doc.printCost ?? 0,
    specification: mapDocumentSpecification(
      doc.settings,
      orderData.fulfillmentMode
    ),
  }));

  const queuePosition = currentStage < 5 ? 2 : 0;

  async function handleCancel() {
    if (cancelling) return;
    setCancelling(true);
    try {
      await cancelOrderApi(orderId);
      refreshOrder();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to cancel order.");
    } finally {
      setCancelling(false);
    }
  }

  function handleCallOperator() {
    if (order.shopPhone) {
      window.location.href = `tel:${order.shopPhone}`;
    }
  }
async function handleReview(review: {
  rating: number;
  feedback: string;
}) {
  try {
    const response = await fetch("/api/reviews", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        orderId,
        rating: review.rating,
        comment: review.feedback,
      }),
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(
        result.message || "Unable to submit review."
      );
    }

    setReviewSubmitted(true);
    
  } catch (error) {
    console.error("Review submission failed:", error);
    throw error;
  }
}

  return (
    <div className="flex flex-1 flex-col bg-[#FAF8FF] text-slate-800">
      <main className="mx-auto w-full max-w-screen flex-1 space-y-3 px-4 py-3 sm:py-6 sm:px-6 lg:px-8">
        <section className="flex flex-col justify-between sm:gap-4 px-2 sm:px-5 md:flex-row md:items-center">
          <div className="max-w-2xl">
            <h1 className="mt-1 font-heading text-2xl sm:text-[32px] sm:leading-11 font-bold tracking-[-0.9px] text-[#00236F]">
              Order Details
            </h1>

            <p className="mt-1 hidden sm:block max-w-2xl text-sm leading-5 text-[#444651]">
              Track spooling, printing progress and your counter pickup token
              in real time.
            </p>
          </div>

          <div className="hidden sm:flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={refreshOrder}
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-[#F2F3FF] px-3.5 py-2.5 text-sm font-medium text-[#131B2E] shadow-sm transition hover:bg-[#E2E7FF]"
            >
              <RefreshCw size={12} className="text-[#005AB6]" />
              Refresh Queue
            </button>

            <Link
              href="/order"
              className="inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-lg bg-[#0072E4] px-4 py-2.5 text-sm font-semibold text-white! shadow-md transition hover:brightness-105"
            >
              <Plus size={12} className="text-white" />
              New Print Order
            </Link>
          </div>
        </section>

        <OrderStatusCard
          orderId={order.id}
          createdAt={order.createdAt}
          status={order.status}
          paymentStatus={order.paymentStatus}
          balance={order.balance}
          onCancel={handleCancel}
        />

        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
          <div className="min-w-0 space-y-4 lg:col-span-8">
            <div className="block sm:hidden">
              <PickupTokenCard
                otp={order.pickupOtp}
                orderId={order.id}
                active={currentStage >= 4 && currentStage < 5 && !isInactive}
              />
            </div>
            <SpoolerTimeline
              currentStage={currentStage}
              updatedAt={timelineUpdatedAt}
              queuePosition={queuePosition}
            />

            <OrderDocumentPanel
              orderId={order.id}
              documents={documentDetails}
            />
          </div>

          <aside className="min-w-0 space-y-4 lg:col-span-4">
            <div className="hidden sm:block">
              <PickupTokenCard
                otp={order.pickupOtp}
                orderId={order.id}
                active={currentStage >= 4 && currentStage < 5 && !isInactive}
              />
            </div>

            <PaymentBreakdown
              documentCost={printingCost}
              preflightCost={0}
              convenienceFee={platformFee}
              deliveryFee={deliveryFee}
              wrapperFee={wrapperFee}
              total={order.total}
              amountDue={order.balance}
              paymentStatus={order.paymentStatus}
            />

            <ReviewPanel
              unlocked={reviewUnlocked}
              onSubmit={handleReview}
            />

            {reviewSubmitted && (
              <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">
                Thanks! Your review has been recorded.
              </p>
            )}

            <AssignedPrintShop
              name={order.shopName}
              address={order.shopAddress}
              phone={order.shopPhone}
              rating={order.shopRating}
              open={!isInactive}
              hours="Monday - Sunday 09:00 - 23:00"
              onCallOperator={handleCallOperator}
            />
          </aside>
        </div>
      </main>
    </div>
  );
}

export default function OrderDetailsPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-[60vh] bg-[#FAF8FF] p-6">
          <div className="mx-auto max-w-7xl animate-pulse">
            <div className="h-8 w-48 rounded bg-slate-200" />
            <div className="mt-6 h-32 rounded-xl bg-white" />
            <div className="mt-5 h-64 rounded-xl bg-white" />
          </div>
        </main>
      }
    >
      <OrderDetailsContent />
    </Suspense>
  );
}