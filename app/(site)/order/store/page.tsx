"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { MapPin, Store, Info, X, ReceiptText, AlertCircle, Loader2, Clock3 } from "lucide-react";

import OrderStepper from "@/components/layout/OrderStepper";
import StoreSearch from "@/components/order/StoreSearch";
import StoreCard from "@/components/order/StoreCard";
import OrderSummary from "@/components/order/OrderSummary";
import FulfillmentModal from "@/components/order/FulfillmentModal";
import {
  useOrderDraft,
  DEFAULT_PRINT_SETTINGS,
  updateDocumentPrinting,
  type UploadedDocumentDraft,
} from "@/lib/order-draft";
import { buildPrintingSelection } from "@/lib/printing-options";
import type { PrintEstimate } from "@/server/printing/types";
import type { FulfillmentMode, PrintShopApi } from "@/types/shop";
import type { CustomerAddress } from "@/types/customer";

const WRAPPER_FEE = 5;

function isColorMode(color?: string) {
  const normalized = (color ?? "").toLowerCase();
  return normalized.includes("color") || normalized.includes("colour");
}

function isDuplexMode(sides?: string) {
  const normalized = (sides ?? "").toLowerCase();
  return normalized.includes("double") || normalized.includes("duplex") || normalized.includes("both");
}

function roundMoney(amount: number) {
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

function estimatePrintCostForShop(
  shop: PrintShopApi,
  documents: UploadedDocumentDraft[]
) {
  const { basePrintCostPerPage, colorSurchargePerPage, duplexSurchargePerPage } =
    shop.pricing;

  return roundMoney(
    documents.reduce((sum, doc) => {
      if (doc.paperPreview && doc.pricedShopId === shop.id) {
        return sum + doc.paperPreview.totalCost;
      }
      // Fallback while a server price is pending, or when a document could not
      // be analyzed (server then prices it with the shop's per-page rates).
      const pages = doc.pageCount ?? 0;
      const quantity = doc.settings?.quantity ?? 1;
      const color = isColorMode(doc.settings?.color) ? colorSurchargePerPage : 0;
      const duplex = isDuplexMode(doc.settings?.sides) ? duplexSurchargePerPage : 0;
      const perPage = Math.max(0, basePrintCostPerPage + color + duplex);
      return sum + perPage * pages * quantity;
    }, 0)
  );
}

type ShopsApiResponse = {
  shops?: PrintShopApi[];
  error?: string;
};

export default function StoreSelectionPage() {
  const router = useRouter();
  const { draft, updateDraft } = useOrderDraft();

  const [shops, setShops] = useState<PrintShopApi[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [manualShopId, setManualShopId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [pricingNotice, setPricingNotice] = useState<string | null>(null);
  const [confirmClosedShop, setConfirmClosedShop] = useState<PrintShopApi | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function loadShops() {
      setLoading(true);
      setError(null);

      try {
        const response = await fetch("/api/shops", {
          method: "GET",
          cache: "no-store",
        });
        const payload = (await response.json().catch(() => ({}))) as ShopsApiResponse;

        if (!response.ok) {
          throw new Error(payload.error || "Unable to load print shops.");
        }

        if (!cancelled) {
          setShops(Array.isArray(payload.shops) ? payload.shops : []);
        }
      } catch (loadError) {
        if (!cancelled) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "Unable to load print shops."
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void loadShops();

    return () => {
      cancelled = true;
    };
  }, []);

  async function retryLoadShops() {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/shops", {
        method: "GET",
        cache: "no-store",
      });
      const payload = (await response.json().catch(() => ({}))) as ShopsApiResponse;
      if (!response.ok) {
        throw new Error(payload.error || "Unable to load print shops.");
      }
      setShops(Array.isArray(payload.shops) ? payload.shops : []);
    } catch (loadError) {
      setError(
        loadError instanceof Error ? loadError.message : "Unable to load print shops."
      );
    } finally {
      setLoading(false);
    }
  }

  const selectedShop = useMemo(() => {
    if (shops.length === 0) return null;
    return (
      shops.find((shop) => shop.id === (manualShopId ?? draft.shopId)) ??
      shops.find((shop) => shop.open) ??
      shops[0]
    );
  }, [shops, manualShopId, draft.shopId]);

  const filteredShops = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return shops;

    return shops.filter((shop) =>
      [shop.name, shop.address, shop.locality, shop.distance]
        .join(" ")
        .toLowerCase()
        .includes(query)
    );
  }, [search, shops]);

  const pricingSignature = selectedShop
    ? `${selectedShop.id}|${draft.documents
        .map(
          (doc) =>
            `${doc.fileKey}:${doc.analysis?.id ?? "none"}:${
              doc.settings ? JSON.stringify(doc.settings) : ""
            }`
        )
        .join("|")}`
    : "";

  useEffect(() => {
    if (!selectedShop) return;
    const shop = selectedShop;
    const documentsToPrice = draft.documents.filter((doc) => doc.analysis && doc.settings);
    if (documentsToPrice.length === 0) return;

    let cancelled = false;
    const timer = setTimeout(() => {
      void (async () => {
        if (!cancelled) setPricingNotice(null);
        for (const doc of documentsToPrice) {
          if (cancelled) return;
          const settingsForDoc = doc.settings ?? DEFAULT_PRINT_SETTINGS;
          const selection = buildPrintingSelection(doc, settingsForDoc);
          if (!selection) continue;

          try {
            const response = await fetch("/api/printing/calculate", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                shopId: shop.id,
                selection,
                color: settingsForDoc.color,
                binding: settingsForDoc.binding,
                finishing: settingsForDoc.finishing,
                fileKey: doc.fileKey,
                fileName: doc.fileName,
                fileType: doc.fileType,
                fileSize: doc.fileSize,
              }),
            });
            const payload = (await response.json().catch(() => null)) as
              | (PrintEstimate & { error?: string })
              | null;

            if (cancelled) return;

            if (!response.ok || !payload || typeof payload.totalCost !== "number") {
              updateDocumentPrinting(doc.fileKey, {
                shopId: shop.id,
                selection,
                preview: null,
                error: payload?.error ?? "Pricing is unavailable for this document.",
              });
            } else {
              updateDocumentPrinting(doc.fileKey, {
                shopId: shop.id,
                selection,
                preview: payload,
                error: null,
              });
            }
          } catch {
            if (!cancelled) {
              updateDocumentPrinting(doc.fileKey, {
                shopId: shop.id,
                selection,
                preview: null,
                error: "Unable to calculate pricing for this document.",
              });
            }
          }
        }
      })();
    }, 300);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pricingSignature]);

  const estimatedPrintCost = useMemo(() => {
    if (!selectedShop) return 0;
    return estimatePrintCostForShop(selectedShop, draft.documents);
  }, [selectedShop, draft.documents]);

  const pricingReady = useMemo(() => {
    if (!selectedShop) return false;
    return draft.documents.every(
      (doc) =>
        !doc.analysis ||
        (Boolean(doc.paperPreview) &&
          doc.pricedShopId === selectedShop.id &&
          !doc.printingError)
    );
  }, [selectedShop, draft.documents]);

  function ensurePricingReady() {
    if (pricingReady) {
      setPricingNotice(null);
      return true;
    }
    setPricingNotice(
      draft.documents.some((doc) => doc.analysis && doc.printingError)
        ? "We couldn't price one or more documents at this shop. Please pick another shop or try again."
        : "Calculating pricing for the selected shop. Please wait a moment."
    );
    return false;
  }

  function handleShopSelect(shop: PrintShopApi) {
    if (!shop.open) {
      setConfirmClosedShop(shop);
      return;
    }
    setManualShopId(shop.id);
  }

  function confirmSelectClosedShop() {
    if (!confirmClosedShop) return;
    setManualShopId(confirmClosedShop.id);
    setConfirmClosedShop(null);
  }

  function handleFulfillmentConfirm(details: {
    fulfillment: FulfillmentMode;
    deliveryAddress: string;
    address: CustomerAddress | null;
    wrapper: boolean;
  }) {
    if (!selectedShop) return;
    if (!ensurePricingReady()) {
      setModalOpen(false);
      return;
    }

    updateDraft({
      shopId: selectedShop.id,
      shopName: selectedShop.name,
      shopAddress: selectedShop.address,
      fulfillment: details.fulfillment,
      deliveryAddress: details.deliveryAddress,
      deliveryAddressDetails: details.address,
      wrapper: details.wrapper,
      deliveryFee:
        details.fulfillment === "delivery" ? selectedShop.pricing.deliveryFee : 0,
      wrapperFee: details.wrapper ? WRAPPER_FEE : 0,
      printingCost: roundMoney(estimatedPrintCost),
    });

    setModalOpen(false);
    router.push("/order/payment");
  }

  const estimatedTotal = roundMoney(estimatedPrintCost);

  return (
    <div className="flex flex-1 flex-col bg-[#f8f8fd] text-slate-800">
      <main className="mx-auto w-full max-w-screen flex-1 px-4 py-5 sm:px-6 lg:px-8">
        <section className="mb-2 sm:mb-4 flex flex-col justify-between gap-3 sm:border-b border-slate-200 sm:bg-white sm:px-4 sm:py-3 md:flex-row md:items-center">
          <div>
            <h1 className="text-2xl max-sm:text-center font-bold tracking-tight">
              Select Nearby Print Shop
            </h1>

            <p className="mt-1 hidden sm:block max-w-2xl text-sm leading-4 text-slate-500">
              Showing verified XeroxMate stations equipped with duplex
              laser hardware. Estimated subtotal is calculated using
              shop pricing.
            </p>
          </div>

          <OrderStepper currentStep={3} />
        </section>

        {pricingNotice && (
          <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-700">
            {pricingNotice}
          </div>
        )}

        <div className="grid items-start gap-5 lg:grid-cols-[1.2fr_0.8fr]">
          <section className="min-w-0">
            <StoreSearch value={search} onChange={setSearch} />

            <div className="mb-3 mt-3 sm:flex items-center justify-between gap-3">
              <p className="text-xs max-sm:text-right text-slate-500">
                {loading
                  ? "Loading print shops..."
                  : `${filteredShops.length} print ${
                      filteredShops.length === 1 ? "shop" : "shops"
                    } found`}
              </p>

              <span className="hidden sm:flex items-center gap-1 text-xs text-slate-500">
                <MapPin size={12} className="text-blue-600" />
                Nearby results
              </span>
            </div>

            <div className="space-y-3 pb-20 lg:pb-0">
              {loading && (
                <div className="rounded-xl border border-slate-200 bg-white px-5 py-12 text-center">
                  <Loader2
                    size={24}
                    className="mx-auto animate-spin text-blue-700"
                  />
                  <p className="mt-3 text-sm font-medium text-slate-700">
                    Loading print shops...
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Fetching active shops and pricing.
                  </p>
                </div>
              )}

              {!loading && error && (
                <div className="rounded-xl border border-rose-200 bg-white px-5 py-10 text-center">
                  <AlertCircle size={26} className="mx-auto text-rose-500" />
                  <h2 className="mt-3 text-sm font-semibold text-slate-800">
                    Could not load print shops
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">{error}</p>
                  <button
                    type="button"
                    onClick={() => void retryLoadShops()}
                    className="mt-4 rounded-lg bg-blue-50 px-4 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                  >
                    Try again
                  </button>
                </div>
              )}

              {!loading && !error &&
                filteredShops.map((shop) => (
                  <StoreCard
                    key={shop.id}
                    shop={shop}
                    selected={selectedShop?.id === shop.id}
                    estimatedTotal={estimatePrintCostForShop(shop, draft.documents)}
                    onSelect={handleShopSelect}
                  />
                ))}

              {!loading && !error && shops.length === 0 && (
                <div className="rounded-xl border border-dashed border-slate-300 bg-white px-5 py-12 text-center">
                  <Store size={26} className="mx-auto text-slate-400" />
                  <h2 className="mt-3 text-sm font-semibold">
                    No approved print shops available
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    Shops will appear here once their verification is approved.
                  </p>
                </div>
              )}

              {!loading && !error && shops.length > 0 && filteredShops.length === 0 && (
                <div className="rounded-xl border border-dashed border-slate-300 bg-white px-5 py-12 text-center">
                  <Store size={26} className="mx-auto text-slate-400" />
                  <h2 className="mt-3 text-sm font-semibold">
                    No print shops found
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    Try another shop name, street, or locality.
                  </p>
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    className="mt-4 rounded-lg bg-blue-50 px-4 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                  >
                    Clear search
                  </button>
                </div>
              )}
            </div>

            <div className="hidden mt-4 sm:flex items-start gap-2 rounded-lg border border-sky-100 bg-sky-50 p-3">
              <Info size={14} className="mt-0.5 shrink-0 text-sky-700" />
              <p className="text-xs leading-4 text-slate-600">
                Shop listings and pricing are loaded from Firestore. Approved shops
                are shown; closed shops can be selected but need confirmation.
              </p>
            </div>
          </section>

          <div className="hidden lg:block lg:sticky lg:top-5">
            {selectedShop ? (
              <OrderSummary
                shop={selectedShop}
                documents={draft.documents}
                printingCost={estimatedPrintCost}
                onContinue={() => {
                  if (ensurePricingReady()) setModalOpen(true);
                }}
                onBack={() => router.push("/order")}
              />
            ) : (
              <aside className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <h2 className="text-base font-bold">Order Summary</h2>
                <p className="mt-2 text-sm text-slate-500">
                  {loading
                    ? "Loading shop details..."
                    : "Select a print shop to continue."}
                </p>
              </aside>
            )}
          </div>
        </div>
      </main>

      <div
        className={`lg:hidden fixed bottom-0 left-0 right-0 bg-white border-t border-slate-200 p-3 shadow-[0_-4px_20px_rgba(0,0,0,0.05)] z-60 ${
          modalOpen ? "hidden" : ""
        }`}
      >
        <button
          type="button"
          onClick={() => setSummaryOpen(true)}
          disabled={!selectedShop || loading}
          className="flex h-11 w-full items-center justify-between rounded-lg bg-linear-to-r from-blue-900 to-blue-600 px-4 text-white font-semibold shadow-sm disabled:cursor-not-allowed disabled:opacity-60"
        >
          <span className="flex items-center gap-2">
            <ReceiptText size={18} />
            View Order Summary
          </span>
          <span className="text-lg font-bold">₹{estimatedTotal.toFixed(2)}</span>
        </button>
      </div>

      {summaryOpen && selectedShop && (
        <div className="lg:hidden fixed inset-0 z-70 flex items-end justify-center">
          <div
            className="absolute inset-0 bg-black/40"
            onClick={() => setSummaryOpen(false)}
          />
          <div className="relative w-full max-h-[90vh] overflow-y-auto rounded-t-2xl bg-white shadow-xl animate-in slide-in-from-bottom">
            <div className="sticky top-0 flex items-center justify-between border-b border-slate-100 bg-white px-4 py-3 rounded-t-2xl">
              <h3 className="text-base font-bold text-slate-900">Order Summary</h3>
              <button
                type="button"
                onClick={() => setSummaryOpen(false)}
                className="rounded-lg p-1.5 hover:bg-slate-100"
              >
                <X size={18} />
              </button>
            </div>
            <div className="p-4">
              <OrderSummary
                shop={selectedShop}
                documents={draft.documents}
                printingCost={estimatedPrintCost}
                onContinue={() => {
                  setSummaryOpen(false);
                  if (ensurePricingReady()) setModalOpen(true);
                }}
                onBack={() => {
                  setSummaryOpen(false);
                }}
              />
            </div>
          </div>
        </div>
      )}

      {selectedShop && (
        <FulfillmentModal
          open={modalOpen}
          shop={selectedShop}
          fileName={draft.fileName ?? "Document.pdf"}
          pageCount={draft.pageCount}
          quantity={draft.settings?.quantity ?? 1}
          printingCost={estimatedPrintCost}
          wrapperDefault={draft.wrapper}
          onClose={() => setModalOpen(false)}
          onConfirm={handleFulfillmentConfirm}
        />
      )}

      {confirmClosedShop && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center px-4">
          <div
            className="absolute inset-0 bg-black/40"
            onClick={() => setConfirmClosedShop(null)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Closed shop confirmation"
            className="relative w-full max-w-md rounded-2xl bg-white p-5 shadow-xl"
          >
            <div className="flex items-start gap-3">
              <div className="mt-0.5 rounded-full bg-rose-100 p-2 text-rose-600">
                <Clock3 size={18} />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Shop is currently closed</h3>
                <p className="mt-1 text-sm text-slate-600">
                  <span className="font-medium text-slate-800">{confirmClosedShop.name}</span> is closed right now.
                  You can still select it, but your order may be accepted later.
                </p>
              </div>
            </div>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmClosedShop(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Choose another
              </button>
              <button
                type="button"
                onClick={confirmSelectClosedShop}
                className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
              >
                Select anyway
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
