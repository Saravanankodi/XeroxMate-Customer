"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import PageHeading from "@/components/my-orders/PageHeading";
import { OrderTab, PrintOrder } from "@/types/order";
import OrderToolbar from "@/components/my-orders/OrderToolbar";
import OrderCard from "@/components/my-orders/OrderCard";
import {
  OrdersApiError,
  cancelOrderApi,
  fetchAllMyOrders,
  mapApiOrderToPrintOrder,
} from "@/lib/orders-api";

function isActive(order: PrintOrder) {
  return !["completed", "cancelled", "rejected"].includes(order.status);
}

function isCancelable(order: PrintOrder) {
  // Must match the server's CUSTOMER_CANCELLABLE_ORDER_STATUSES.
  return ["pending_payment", "awaiting_acceptance", "payment_failed"].includes(
    order.status
  );
}

export default function MyOrdersPage() {
  const [orders, setOrders] = useState<PrintOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [activeTab, setActiveTab] = useState<OrderTab>("active");
  const [search, setSearch] = useState("");
  const [dateRange, setDateRange] = useState("30");
  const [sortOrder, setSortOrder] = useState("newest");
  const inFlightRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    let controller: AbortController | null = null;

    async function loadOrders() {
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      controller = new AbortController();

      try {
        const apiOrders = await fetchAllMyOrders({ signal: controller.signal });
        if (!cancelled) {
          setOrders(apiOrders.map(mapApiOrderToPrintOrder));
          setError(null);
        }
      } catch (err) {
        if (cancelled || (err instanceof Error && err.name === "AbortError")) return;
        if (err instanceof OrdersApiError && err.status === 401) {
          setError("Please sign in to view your orders.");
        } else {
          setError(err instanceof Error ? err.message : "Unable to load orders.");
        }
      } finally {
        inFlightRef.current = false;
        if (!cancelled) setLoading(false);
      }
    }

    void loadOrders();
    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      void loadOrders();
    }, 5000);

    return () => {
      cancelled = true;
      controller?.abort();
      clearInterval(interval);
    };
  }, [refreshKey]);

  const counts: Record<OrderTab, number> = {
    active: orders.filter(isActive).length,
    completed: orders.filter((o) => o.status === "completed").length,
    all: orders.length,
    cancelled: orders.filter((o) => o.status === "cancelled").length,
    rejected: orders.filter((o) => o.status === "rejected").length,
  };

  const filteredOrders = useMemo(() => {
    const query = search.trim().toLowerCase();
    const rangeDays = dateRange === "all" ? null : Number(dateRange);
    const latestSubmittedAt = orders.reduce(
      (latest, order) => Math.max(latest, Date.parse(order.submittedAt)),
      0,
    );
    const cutoff =
      rangeDays && !Number.isNaN(rangeDays)
        ? latestSubmittedAt - rangeDays * 24 * 60 * 60 * 1000
        : null;

    const filtered = orders.filter((order) => {
      const matchesTab =
        activeTab === "all" ||
        (activeTab === "active" && isActive(order)) ||
        (activeTab === "completed" && order.status === "completed") ||
        (activeTab === "cancelled" && order.status === "cancelled") ||
        (activeTab === "rejected" && order.status === "rejected");

      const matchesSearch = [
        order.id,
        order.orderCode ?? "",
        order.shopName,
        order.location,
      ].some((value) => value.toLowerCase().includes(query));

      const submittedAt = Date.parse(order.submittedAt);
      const matchesDate =
        !cutoff || Number.isNaN(submittedAt) || submittedAt >= cutoff;

      return matchesTab && matchesSearch && matchesDate;
    });

    return [...filtered].sort((a, b) => {
      if (sortOrder === "amount-high") {
        return b.total - a.total;
      }

      if (sortOrder === "amount-low") {
        return a.total - b.total;
      }

      const aDate = Date.parse(a.submittedAt);
      const bDate = Date.parse(b.submittedAt);

      return sortOrder === "oldest" ? aDate - bDate : bDate - aDate;
    });
  }, [orders, activeTab, search, dateRange, sortOrder]);

  function refreshOrders() {
    setLoading(true);
    setRefreshKey((key) => key + 1);
  }

  async function cancelOrder(id: string) {
    try {
      await cancelOrderApi(id);
      setRefreshKey((key) => key + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to cancel order.");
    }
  }

  const activeJobsHeading =
    activeTab === "active"
      ? "Active Campus Print Jobs"
      : activeTab === "completed"
        ? "Completed Print Jobs"
        : activeTab === "cancelled"
          ? "Cancelled Print Orders"
          : activeTab === "rejected"
            ? "Rejected Print Orders"
            : "All Print Orders";

  return (
    <div className="flex flex-1 flex-col bg-[#FAF8FF]">
      <main className="mx-auto w-full max-w-screen flex-1 space-y-4 px-4 py-6 sm:px-6 lg:px-8">
        <PageHeading onRefresh={refreshOrders} />

        <OrderToolbar
          activeTab={activeTab}
          onTabChange={setActiveTab}
          counts={counts}
          search={search}
          onSearchChange={setSearch}
          dateRange={dateRange}
          onDateRangeChange={setDateRange}
          sortOrder={sortOrder}
          onSortChange={setSortOrder}
        />

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        <section className="grid grid-cols-1 items-start gap-5">
          <div className="min-w-0">
            <div className="mb-4 hidden sm:flex items-center justify-between gap-4 px-3">
              <div className="flex items-center gap-2">
                <span className="size-2.5 rounded-full bg-[#0072E4]" />
                <h2 className="font-heading text-sm sm:text-lg sm:leading-6 font-bold text-[#00236F]">
                  {activeJobsHeading}
                </h2>
              </div>

              <span className="text-[10px] sm:text-xs sm:leading-3.5 font-semibold text-[#444651]">
                Auto-syncing every 5s
              </span>
            </div>

            <div className="space-y-2 sm:space-y-4 w-full grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-x-5 gap-y-2">
              {loading ? (
                <div className="rounded-2xl bg-white p-10 text-center shadow-sm">
                  <p className="font-semibold text-slate-800">Loading orders...</p>
                </div>
              ) : filteredOrders.length ? (
                filteredOrders.map((order) => (
                  <OrderCard
                    key={order.id}
                    order={order}
                    canCancel={isCancelable(order)}
                    onCancel={cancelOrder}
                  />
                ))
              ) : (
                <div className="rounded-2xl bg-white p-10 text-center shadow-sm">
                  <p className="font-semibold text-slate-800">No orders found</p>
                  <p className="mt-1 text-sm text-slate-500">
                    Try another status or search term.
                  </p>
                </div>
              )}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
