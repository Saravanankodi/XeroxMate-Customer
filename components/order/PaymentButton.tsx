"use client";

import { useState, useCallback, useEffect, useRef } from "react";
import { Loader2, CheckCircle, AlertCircle, CreditCard } from "lucide-react";

import type { CreateOrderRequest } from "@/server/order/order-validation";

export type CheckoutSuccess = {
  orderId: string;
  orderCode: string;
};

type PaymentButtonProps = {
  orderPayload: CreateOrderRequest;
  mode: "full" | "advance";
  amountDisplay: string;
  onSuccess: (result: CheckoutSuccess) => void;
  onFailure: (error: string) => void;
  disabled?: boolean;
  className?: string;
};

interface RazorpayResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

interface RazorpayError {
  error?: {
    description?: string;
  };
}

declare global {
  interface Window {
    Razorpay: new (options: RazorpayOptions) => RazorpayInstance;
  }
}

interface RazorpayOptions {
  key: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  order_id: string;
  handler: (response: RazorpayResponse) => void;
  prefill: {
    name: string;
    email: string;
    contact: string;
  };
  notes: Record<string, string>;
  theme: { color: string };
  modal: {
    ondismiss: () => void;
    escape: boolean;
    backdropclose: boolean;
  };
  retry: { enabled: boolean; max_count: number };
  timeout: number;
}

interface RazorpayInstance {
  on: (event: string, handler: (response: RazorpayError) => void) => void;
  open: () => void;
}

export default function PaymentButton({
  orderPayload,
  mode,
  amountDisplay,
  onSuccess,
  onFailure,
  disabled = false,
  className = "",
}: PaymentButtonProps) {
  const [status, setStatus] = useState<"idle" | "loading" | "processing" | "success" | "error">("idle");
  const statusRef = useRef(status);
  const settledRef = useRef(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [razorpayLoaded, setRazorpayLoaded] = useState(false);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  useEffect(() => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => setRazorpayLoaded(true);
    script.onerror = () => setErrorMessage("Failed to load payment gateway. Please refresh and try again.");
    document.body.appendChild(script);
    return () => {
      document.body.removeChild(script);
    };
  }, []);

  const handlePayment = useCallback(async () => {
    if (disabled || status === "loading" || status === "processing" || settledRef.current) return;

    if (!razorpayLoaded) {
      setErrorMessage("Payment gateway is still loading. Please wait a moment and try again.");
      setStatus("error");
      onFailure("Payment gateway not ready");
      return;
    }

    setStatus("loading");
    setErrorMessage(null);

    try {
      // Price the order and open a Razorpay order. No Firestore order exists yet.
      const checkoutResponse = await fetch("/api/payments/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ order: orderPayload, mode }),
      });

      const checkoutData = await checkoutResponse.json();

      if (!checkoutResponse.ok || !checkoutData.ok) {
        throw new Error(checkoutData.error || "Failed to start checkout");
      }

      setStatus("processing");

      const options: RazorpayOptions = {
        key: checkoutData.keyId,
        amount: checkoutData.amountMinor,
        currency: checkoutData.currency,
        name: "Xeroxmate",
        description: mode === "full" ? "Full Payment" : "Advance Payment (50%)",
        order_id: checkoutData.razorpayOrderId,
        handler: async (response: RazorpayResponse) => {
          setStatus("processing");
          try {
            // Verify the signature, then create and settle the order server-side.
            const verifyResponse = await fetch("/api/payments/verify-checkout", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                checkoutId: checkoutData.checkoutId,
                razorpayOrderId: response.razorpay_order_id,
                razorpayPaymentId: response.razorpay_payment_id,
                razorpaySignature: response.razorpay_signature,
              }),
            });

            const verifyData = await verifyResponse.json();

            if (!verifyResponse.ok || !verifyData.ok) {
              throw new Error(verifyData.error || "Payment verification failed");
            }

            settledRef.current = true;
            setStatus("success");
            onSuccess({
              orderId: verifyData.order.id,
              orderCode: verifyData.order.orderCode ?? verifyData.order.id,
            });
          } catch (error) {
            const message = error instanceof Error ? error.message : "Payment verification failed";
            setStatus("error");
            setErrorMessage(message);
            onFailure(message);
          }
        },
        prefill: {
          name: "",
          email: "",
          contact: "",
        },
        notes: {
          checkoutId: checkoutData.checkoutId,
        },
        theme: {
          color: "#00236F",
        },
        modal: {
          ondismiss: () => {
            if (statusRef.current === "processing") return;
            setStatus("error");
            setErrorMessage("Payment cancelled. Please try again.");
            onFailure("Payment cancelled by user");
          },
          escape: true,
          backdropclose: false,
        },
        retry: {
          enabled: true,
          max_count: 3,
        },
        timeout: 300,
      };

      const rzp: RazorpayInstance = new window.Razorpay(options);
      rzp.on("payment.failed", (response: RazorpayError) => {
        setStatus("error");
        const message = response.error?.description || "Payment failed. Please try again.";
        setErrorMessage(message);
        onFailure(message);
      });
      rzp.open();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to initiate payment";
      setStatus("error");
      setErrorMessage(message);
      onFailure(message);
    }
  }, [disabled, orderPayload, mode, razorpayLoaded, onSuccess, onFailure, status]);

  const renderButton = () => {
    switch (status) {
      case "loading":
        return (
          <button
            type="button"
            disabled
            className={`inline-flex items-center justify-center gap-2 rounded-xl bg-[#00236F] px-6 py-3 font-heading text-base font-semibold leading-4 text-white transition opacity-60 cursor-not-allowed ${className}`}
          >
            <Loader2 size={18} className="animate-spin" strokeWidth={2.5} />
            <span>Initializing...</span>
          </button>
        );
      case "processing":
        return (
          <button
            type="button"
            disabled
            className={`inline-flex items-center justify-center gap-2 rounded-xl bg-[#00236F] px-6 py-3 font-heading text-base font-semibold leading-4 text-white transition opacity-60 cursor-not-allowed ${className}`}
          >
            <Loader2 size={18} className="animate-spin" strokeWidth={2.5} />
            <span>Processing Payment...</span>
          </button>
        );
      case "success":
        return (
          <button
            type="button"
            disabled
            className={`inline-flex items-center justify-center gap-2 rounded-xl bg-[#005C3D] px-6 py-3 font-heading text-base font-semibold leading-4 text-white ${className}`}
          >
            <CheckCircle size={18} strokeWidth={2.5} />
            <span>Payment Successful</span>
          </button>
        );
      case "error":
        return (
          <div className="w-full space-y-3">
            <button
              type="button"
              onClick={handlePayment}
              disabled={disabled}
              className={`inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#00236F] px-6 py-3 font-heading text-base font-semibold leading-4 text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60 ${className}`}
            >
              <CreditCard size={18} strokeWidth={2.5} />
              <span>Retry Payment {amountDisplay}</span>
            </button>
            {errorMessage && (
              <p className="text-center text-sm text-red-600 flex items-center justify-center gap-1">
                <AlertCircle size={14} strokeWidth={2} />
                {errorMessage}
              </p>
            )}
          </div>
        );
      default:
        return (
          <button
            type="button"
            onClick={handlePayment}
            disabled={disabled || !razorpayLoaded}
            className={`inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#00236F] px-6 py-3 font-heading text-base font-semibold leading-4 text-white shadow-[0px_4px_6px_rgba(0,35,111,0.2)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60 ${className}`}
          >
            <CreditCard size={18} strokeWidth={2.5} />
            <span>Pay {amountDisplay}</span>
          </button>
        );
    }
  };

  return <div className="w-full">{renderButton()}</div>;
}
