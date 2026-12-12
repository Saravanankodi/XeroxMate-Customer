"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, CreditCard, Loader2, AlertCircle } from "lucide-react";

import OrderStepper from "@/components/layout/OrderStepper";
import PaymentMethod, {
  type PaymentType,
} from "@/components/order/PaymentMethod";
import PaymentSummary from "@/components/order/PaymentSummary";
import OrderSuccess from "@/components/order/OrderSuccess";
import ShopOperatorNotes from "@/components/order/ShopOperatorNotes";
import PrintShopCard from "@/components/order/PrintShopCard";
import PaymentButton from "@/components/order/PaymentButton";

import { DEFAULT_PRINT_SETTINGS, useOrderDraft } from "@/lib/order-draft";

const CAMPUS_SUBSIDY = 0.04;
const PLATFORM_FEE = 0;

function getPaymentLabel(paymentType: PaymentType) {
  switch (paymentType) {
    case "payAtShop":
      return "Pickup Pay";
    case "CashOnDelivery":
      return "Cash on Delivery";
    case "payAdvance":
      return "50% Advance";
    default:
      return "UPI selected";
  }
}

function getPaymentMethod(paymentType: PaymentType): "razorpay_full" | "razorpay_advance" | "pay_at_shop" | "cash_on_delivery" {
  switch (paymentType) {
    case "payFull":
      return "razorpay_full";
    case "payAdvance":
      return "razorpay_advance";
    case "CashOnDelivery":
      return "cash_on_delivery";
    case "payAtShop":
    default:
      return "pay_at_shop";
  }
}

function isOnlinePayment(paymentType: PaymentType) {
  return paymentType === "payFull" || paymentType === "payAdvance";
}

/**
 * Share of the order total collected online for a payment method:
 * Pay Full -> 100%, Pay Advance -> 50%, other (pickup/delivery) -> 0%.
 * Mirrors the server-side ONLINE_PAYMENT_PERCENT so the preview matches the
 * amount charged by Razorpay.
 */
function onlineAmountFor(paymentType: PaymentType, total: number) {
  if (paymentType === "payFull") return total;
  if (paymentType === "payAdvance") return total / 2;
  return 0;
}

type CreatedOrder = {
  id: string;
  orderCode: string;
  totalAmount: number;
  onlinePayableAmount: number;
};

export default function PaymentPage() {
  const router = useRouter();
  const { draft, updateDraft, resetDraft } = useOrderDraft();

  const [paymentType, setPaymentType] = useState<PaymentType>("payFull");
  const [submitted, setSubmitted] = useState(false);
  const [createdOrder, setCreatedOrder] = useState<CreatedOrder | null>(null);
  const [isCreatingOrder, setIsCreatingOrder] = useState(false);
  const [createOrderError, setCreateOrderError] = useState<string | null>(null);

  const shopName = draft.shopName ?? "Tamil Printers";
  const shopAddress =
    draft.shopAddress ??
    "No.4 Bismi Nagar, Baburajapuram, Kumbakonam, Tamil Nadu 612302";

  const fileName =
    draft.documents.length > 1
      ? `${draft.documents.length} documents`
      : draft.documents[0]?.fileName ?? draft.fileName ?? "Document.pdf";
  const pageCount = draft.pageCount ?? 1;
  const primarySettings = draft.documents[0]?.settings ?? draft.settings;
  const summaryDocuments = draft.documents.map((doc) => ({
    fileName: doc.fileName,
    pageCount: doc.pageCount ?? 0,
    copies: doc.settings?.quantity ?? 1,
  }));
  const printingCost = draft.printingCost || 1.5;
  const deliveryFee = draft.deliveryFee ?? 0;
  const wrapperFee = draft.wrapperFee ?? 0;
  const operatorNotes = draft.operatorNotes ?? "";

  const subtotal = printingCost + deliveryFee + wrapperFee + PLATFORM_FEE;
  const subsidy = Math.min(CAMPUS_SUBSIDY, subtotal);
  const total = Math.max(0, subtotal - subsidy);

  const fulfillmentMode =
    draft.fulfillment === "delivery" ? "Home Delivery" : "Pickup At Shop";

  const paymentMethod = getPaymentMethod(paymentType);
  const isOnline = isOnlinePayment(paymentType);
  const estimatedOnline = onlineAmountFor(paymentType, total);
  // Once the order is persisted, use the server-calculated split so the
  // Razorpay charge always matches what is stored in Firestore.
  const amountToPay = createdOrder?.onlinePayableAmount ?? estimatedOnline;
  const amountDisplay = `₹${amountToPay.toFixed(2)}`;
  const orderId = createdOrder?.id ?? null;
  const displayOrderId = createdOrder?.orderCode ?? createdOrder?.id ?? null;

  async function createOrderOnServer(): Promise<CreatedOrder | null> {
    if (isCreatingOrder) return null;

    setIsCreatingOrder(true);
    setCreateOrderError(null);

    try {
      const idempotencyKey = `idem_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      const response = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          shopId: draft.shopId,
          fulfillmentMode: draft.fulfillment,
          deliveryAddress:
            draft.fulfillment === "delivery" && draft.deliveryAddress
              ? { line1: draft.deliveryAddress }
              : null,
          paymentMethod,
          customerNote: operatorNotes,
          documents: draft.documents.map((doc) => ({
            fileKey: doc.fileKey,
            fileName: doc.fileName,
            fileType: doc.fileType,
            fileSize: doc.fileSize,
            pageCount: doc.pageCount,
            settings: doc.settings ?? DEFAULT_PRINT_SETTINGS,
            printing: doc.printing ?? undefined,
          })),
          idempotencyKey,
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.ok) {
        throw new Error(data.error || "Failed to create order");
      }
      return {
        id: data.order.id,
        orderCode: data.order.orderCode ?? data.order.id,
        totalAmount: data.order.totalAmount,
        onlinePayableAmount: data.order.onlinePayableAmount ?? 0,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to create order";
      setCreateOrderError(message);
      return null;
    } finally {
      setIsCreatingOrder(false);
    }
  }

  async function handlePlaceOrder() {
    if (submitted || isCreatingOrder || createdOrder) return;

    // Every order (online or offline) is persisted to Firestore first. For
    // online methods the order stays in `pending_payment` and the Razorpay
    // charge is collected afterwards; offline methods finalize immediately.
    const order = await createOrderOnServer();
    if (!order) return;

    setCreatedOrder(order);

    if (!isOnline) {
      setSubmitted(true);
    }
  }

  function handlePaymentSuccess(paymentId: string) {
    console.log("Payment successful:", paymentId);
    setSubmitted(true);
  }

  function handlePaymentFailure(error: string) {
    console.error("Payment failed:", error);
  }

  const paidOnline = isOnline && !isCreatingOrder ? amountToPay : 0;

  return (
    <div className="flex flex-1 flex-col bg-[#FAF8FF] text-[#131B2E]">
      <main className="mx-auto w-full max-w-screen flex-1 px-4 py-5 sm:px-6 lg:px-8">
        {!submitted && (
          <>
            <section className="sm:mb-5 mb-2 flex flex-col justify-between gap-2 sm:gap-4 rounded-xl sm:border-b border-[rgba(226,232,240,0.8)] sm:bg-white px-3 py-2 sm:px-5 sm:py-4 sm:shadow-[0px_1px_2px_rgba(0,0,0,0.05)] md:flex-row md:items-center">
              <div className="flex items-center gap-3">
                <div className="hidden sm:flex size-10 shrink-0 items-center justify-center rounded-lg bg-[#1E3A8A] text-[#90A8FF]">
                  <CreditCard size={20} strokeWidth={2} />
                </div>

                <div>
                  <h1 className="font-heading text-xl sm:text-2xl font-bold sm:leading-7 tracking-[-0.45px] text-[#0F172A]">
                    Review &amp; Instant Pay
                  </h1>
                </div>
              </div>

              <OrderStepper currentStep={4} />
            </section>

            <div className="grid items-start gap-6 lg:grid-cols-[7fr_5fr]">
              <div className="space-y-4">
                <PaymentMethod
                  value={paymentType}
                  onChange={setPaymentType}
                  disabled={Boolean(createdOrder)}
                />

                <ShopOperatorNotes
                  value={operatorNotes}
                  onChange={(value) => updateDraft({ operatorNotes: value })}
                />

                <PrintShopCard
                  name={shopName}
                  rating={5.0}
                  reviewCount={142}
                  partnerLabel="Anna Univ Partner Node"
                  phoneNumber="+919876543210"
                  address={shopAddress}
                  openingHours="9:00 AM – 11:00 PM"
                />
              </div>

              <div className="space-y-4 lg:sticky lg:top-5">
                <PaymentSummary
                  shopName={shopName}
                  shopAddress={shopAddress}
                  fileName={fileName}
                  pageCount={pageCount}
                  documents={summaryDocuments}
                  printingCost={printingCost}
                  deliveryFee={deliveryFee}
                  wrapperFee={wrapperFee}
                  copyCount={1}
                  printMode={
                    primarySettings
                      ? `${primarySettings.color === "Colour" ? "Colour" : "B/W"} ${
                          primarySettings.sides === "Front and back" ? "Duplex" : "Single"
                        }`
                      : "B/W Duplex"
                  }
                  fulfillmentMode={fulfillmentMode}
                  deliveryAddress={
                    draft.fulfillment === "delivery" ? shopAddress : "—"
                  }
                  paymentScheme={getPaymentLabel(paymentType)}
                  operatorInstructions={operatorNotes || "—"}
                  subsidy={subsidy}
                  platformFee={PLATFORM_FEE}
                />

                {isOnline && orderId && (
                  <PaymentButton
                    orderId={orderId}
                    mode={paymentType === "payAdvance" ? "advance" : "full"}
                    amountDisplay={amountDisplay}
                    onSuccess={handlePaymentSuccess}
                    onFailure={handlePaymentFailure}
                    disabled={isCreatingOrder}
                    className="w-full"
                  />
                )}

                {!isOnline && (
                  <div className="flex max-sm:justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => router.push("/order/store")}
                      className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#F2F3FF] px-4 py-2 text-base font-bold leading-5 text-[#131B2E] transition hover:bg-[#E5E8FF]"
                    >
                      <ArrowLeft size={16} strokeWidth={2.2} />
                      Back
                    </button>

                    <button
                      type="button"
                      onClick={handlePlaceOrder}
                      disabled={submitted || isCreatingOrder}
                      className="inline-flex sm:flex-1 items-center justify-center gap-2 rounded-xl bg-[#00236F] sm:px-6 px-3 py-2 font-heading text-base font-semibold leading-4 text-white shadow-[0px_4px_6px_rgba(0,35,111,0.2)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <span className="hidden sm:block">Confirm &amp;</span> Place Order
                      <ArrowRight size={16} strokeWidth={2.2} />
                    </button>
                  </div>
                )}

                {isOnline && !orderId && !isCreatingOrder && (
                  <div className="flex max-sm:justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => router.push("/order/store")}
                      className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#F2F3FF] px-4 py-2 text-base font-bold leading-5 text-[#131B2E] transition hover:bg-[#E5E8FF]"
                    >
                      <ArrowLeft size={16} strokeWidth={2.2} />
                      Back
                    </button>

                    <button
                      type="button"
                      onClick={handlePlaceOrder}
                      disabled={submitted || isCreatingOrder}
                      className="inline-flex sm:flex-1 items-center justify-center gap-2 rounded-xl bg-[#00236F] sm:px-6 px-3 py-2 font-heading text-base font-semibold leading-4 text-white shadow-[0px_4px_6px_rgba(0,35,111,0.2)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <span className="hidden sm:block">Create Order &amp;</span> Continue
                      <ArrowRight size={16} strokeWidth={2.2} />
                    </button>
                  </div>
                )}

                {isOnline && isCreatingOrder && (
                  <div className="flex items-center justify-center gap-2 px-4 py-3 text-center text-sm text-[#444651]">
                    <Loader2 size={16} className="animate-spin" strokeWidth={2.5} />
                    <span>Creating order...</span>
                  </div>
                )}

                {createOrderError && (
                  <div className="rounded-xl bg-red-50 border border-red-200 p-4">
                    <p className="text-red-700 flex items-center gap-2">
                      <AlertCircle size={16} strokeWidth={2} />
                      {createOrderError}
                    </p>
                  </div>
                )}
              </div>
            </div>
          </>
        )}

        {submitted && orderId && (
          <div className="">
            <OrderSuccess
              orderId={displayOrderId ?? orderId}
              shopName={shopName}
              paymentLabel={getPaymentLabel(paymentType)}
              fileName={fileName}
              pageCount={pageCount}
              printingCost={printingCost}
              deliveryFee={deliveryFee}
              wrapperFee={wrapperFee}
              subsidy={subsidy}
              paidOnline={paidOnline}
              onViewOrders={() => {
                resetDraft();
                router.push("/my-orders");
              }}
              onBackHome={() => {
                resetDraft();
                router.push("/");
              }}
            />
          </div>
        )}
      </main>
    </div>
  );
}