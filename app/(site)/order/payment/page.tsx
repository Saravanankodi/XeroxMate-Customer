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
import PaymentButton, { type CheckoutSuccess } from "@/components/order/PaymentButton";

import { DEFAULT_PRINT_SETTINGS, useOrderDraft } from "@/lib/order-draft";
import { computeOrderAmounts } from "@/lib/pricing";
import { getOrderErrorMessage } from "@/lib/order-errors";
import type { CreateOrderRequest } from "@/server/order/order-validation";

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

function isPaymentTypeAllowed(
  paymentType: PaymentType,
  fulfillment: "pickup" | "delivery"
) {
  // Pay-at-shop needs pickup; cash-on-delivery needs delivery.
  return fulfillment === "delivery"
    ? paymentType !== "payAtShop"
    : paymentType !== "CashOnDelivery";
}

type SuccessSnapshot = {
  order: CheckoutSuccess;
  shopName: string;
  paymentLabel: string;
  fileName: string;
  pageCount: number;
  printingCost: number;
  deliveryFee: number;
  wrapperFee: number;
  platformFee: number;
  paidOnline: number;
};

export default function PaymentPage() {
  const router = useRouter();
  const { draft, updateDraft, resetDraft } = useOrderDraft();

  const [paymentType, setPaymentType] = useState<PaymentType>("payFull");
  const [success, setSuccess] = useState<SuccessSnapshot | null>(null);
  const [isPlacingOrder, setIsPlacingOrder] = useState(false);
  const [placeOrderError, setPlaceOrderError] = useState<string | null>(null);

  const fulfillment = draft.fulfillment ?? "pickup";
  // Ignore a stale selection that no longer matches the fulfillment mode.
  const effectivePaymentType: PaymentType = isPaymentTypeAllowed(paymentType, fulfillment)
    ? paymentType
    : "payFull";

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
  const summaryDocuments = draft.documents.map((doc) => {
    const price =
      doc.paperPreview && doc.pricedShopId && doc.pricedShopId === draft.shopId
        ? doc.paperPreview.totalCost
        : null;
    return {
      fileName: doc.fileName,
      pageCount: doc.pageCount ?? 0,
      copies: doc.settings?.quantity ?? 1,
      price,
    };
  });
  const printingCost = draft.printingCost || 1.5;
  const deliveryFee = draft.deliveryFee ?? 0;
  const wrapperFee = draft.wrapperFee ?? 0;
  const operatorNotes = draft.operatorNotes ?? "";

  const { platformFee, totalAmount: total } = computeOrderAmounts({
    printingCost,
    deliveryFee,
    wrapperFee,
  });

  const fulfillmentMode =
    draft.fulfillment === "delivery" ? "Home Delivery" : "Pickup At Shop";

  const paymentMethod = getPaymentMethod(effectivePaymentType);
  const isOnline = isOnlinePayment(effectivePaymentType);
  const paidOnline = isOnline
    ? effectivePaymentType === "payAdvance"
      ? total / 2
      : total
    : 0;
  const amountDisplay = `₹${paidOnline.toFixed(2)}`;

  function buildDeliveryAddress(): CreateOrderRequest["deliveryAddress"] {
    if (draft.fulfillment !== "delivery") return null;

    const line1 = draft.deliveryAddress ?? "";
    const details = draft.deliveryAddressDetails;

    if (!details) {
      if (!line1) return null;
      return {
        name: "",
        contactNumber: "",
        label: "Delivery",
        building: "",
        street: "",
        area: "",
        city: "",
        pin: "",
        line1,
      };
    }

    return {
      name: details.name,
      contactNumber: details.contactNumber,
      label: details.label || "Delivery",
      building: details.building,
      street: details.street,
      area: details.area,
      city: details.city,
      pin: details.pin,
      line1,
    };
  }

  function buildOrderPayload(): CreateOrderRequest {
    return {
      shopId: draft.shopId ?? "",
      fulfillmentMode: draft.fulfillment ?? "pickup",
      deliveryAddress: buildDeliveryAddress(),
      paymentMethod,
      customerNote: operatorNotes,
      documents: draft.documents.map((doc) => ({
        fileKey: doc.fileKey,
        fileName: doc.fileName,
        fileType: doc.fileType as CreateOrderRequest["documents"][number]["fileType"],
        fileSize: doc.fileSize,
        pageCount: doc.pageCount,
        settings: doc.settings ?? DEFAULT_PRINT_SETTINGS,
        printing: doc.printing ?? undefined,
      })),
    };
  }

  function handleSuccess(result: CheckoutSuccess) {
    // Snapshot for the receipt, then clear the draft so a new order cannot
    // reuse old draft data or a stale success screen.
    setSuccess({
      order: result,
      shopName,
      paymentLabel: getPaymentLabel(effectivePaymentType),
      fileName,
      pageCount,
      printingCost,
      deliveryFee,
      wrapperFee,
      platformFee,
      paidOnline,
    });
    resetDraft();
  }

  function handlePaymentFailure(error: string) {
    console.error("Payment failed:", error);
  }

  async function placeOfflineOrder() {
    if (success || isPlacingOrder) return;

    setIsPlacingOrder(true);
    setPlaceOrderError(null);

    try {
      // Offline methods (pay at shop / cash on delivery) are persisted
      // immediately — no online payment is collected.
      const response = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildOrderPayload()),
      });

      const data = await response.json();

      if (!response.ok || !data.ok) {
        throw new Error(getOrderErrorMessage(data, "Unable to place your order."));
      }

      handleSuccess({
        orderId: data.order.id,
        orderCode: data.order.orderCode ?? data.order.id,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to place order";
      setPlaceOrderError(message);
    } finally {
      setIsPlacingOrder(false);
    }
  }

  const displayOrderId = success?.order.orderCode ?? success?.order.orderId ?? "";
  const showSuccess = success !== null && draft.documents.length === 0;

  return (
    <div className="flex flex-1 flex-col bg-[#FAF8FF] text-[#131B2E]">
      <main className="mx-auto w-full max-w-screen flex-1 px-4 py-5 sm:px-6 lg:px-8">
        {!showSuccess && (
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
                    value={effectivePaymentType}
                    onChange={setPaymentType}
                    disabled={Boolean(success)}
                    fulfillment={fulfillment}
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
                  paymentScheme={getPaymentLabel(effectivePaymentType)}
                  operatorInstructions={operatorNotes || "—"}
                  platformFee={platformFee}
                />

                <div className="flex justify-between">
                  <button
                    type="button"
                    onClick={() => router.push("/order/store")}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#F2F3FF] px-4 py-2 text-base font-bold leading-5 text-[#131B2E] transition hover:bg-[#E5E8FF]"
                  >
                    <ArrowLeft size={16} strokeWidth={2.2} />
                    Back
                  </button>

                  {isOnline ? (
                    <div className="">
                      <PaymentButton
                        orderPayload={buildOrderPayload()}
                        mode={effectivePaymentType === "payAdvance" ? "advance" : "full"}
                        amountDisplay={amountDisplay}
                        onSuccess={handleSuccess}
                        onFailure={handlePaymentFailure}
                      />
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={placeOfflineOrder}
                      disabled={Boolean(success) || isPlacingOrder}
                      className="inline-flex sm:flex-1 items-center justify-center gap-2 rounded-xl bg-[#00236F] sm:px-6 px-3 py-2 font-heading text-base font-semibold leading-4 text-white shadow-[0px_4px_6px_rgba(0,35,111,0.2)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {isPlacingOrder ? (
                        <>
                          <Loader2 size={16} className="animate-spin" strokeWidth={2.5} />
                          <span>Placing Order...</span>
                        </>
                      ) : (
                        <>
                          <span className="hidden sm:block">Confirm &amp;</span> Place Order
                          <ArrowRight size={16} strokeWidth={2.2} />
                        </>
                      )}
                    </button>
                  )}
                </div>

                {placeOrderError && (
                  <div className="rounded-xl bg-red-50 border border-red-200 p-4">
                    <p className="text-red-700 flex items-center gap-2">
                      <AlertCircle size={16} strokeWidth={2} />
                      {placeOrderError}
                    </p>
                  </div>
                )}
              </div>
            </div>
          </>
        )}

        {showSuccess && success && (
          <div className="">
            <OrderSuccess
              orderId={displayOrderId}
              shopName={success.shopName}
              paymentLabel={success.paymentLabel}
              fileName={success.fileName}
              pageCount={success.pageCount}
              printingCost={success.printingCost}
              deliveryFee={success.deliveryFee}
              wrapperFee={success.wrapperFee}
              platformFee={success.platformFee}
              paidOnline={success.paidOnline}
              onViewOrders={() => {
                router.push("/my-orders");
              }}
              onBackHome={() => {
                router.push("/");
              }}
            />
          </div>
        )}
      </main>
    </div>
  );
}
