"use client";
import { useEffect, useState, useCallback, Fragment } from "react";
import Link from "next/link";
import { authFetch, SessionExpiredError } from "@/lib/api";
import { downloadLabelPng, shareLabelPng } from "@/lib/downloadLabel";
import LockerPicker from "@/components/LockerPicker";
import BuyingTab from "./BuyingTab";
import TradeDayTab from "./TradeDayTab";
import ClaimSaleTab from "./ClaimSaleTab";
import PullSheetTab from "./PullSheetTab";
import CouponsTab from "./CouponsTab";
import SalesTab from "./SalesTab";
import BulkBucksTab from "./BulkBucksTab";
import AuctionsTab from "./AuctionsTab";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "https://pokemart-api-production.up.railway.app";

// Michael, 2026-08-12: "build an admin app, that does all my functions we
// have on Django, on railway... basically a full Orders app" -- status
// updates, Pull Sheet printing, Invoice printing, for both real checkout
// Orders and Manual Invoices, without going through Django admin's own
// plain templates. Print/PDF/Email actions still open the existing
// Django-admin-protected endpoints in a new tab (session auth) -- this
// dashboard's own data comes over JWT (authFetch), a deliberate split
// rather than rebuilding print/PDF/email generation a second time. That
// means: Michael must be logged into /admin/ in the same browser for the
// action buttons below to work, same as they already require today from
// inside Django admin itself.

const STATUS_CHOICES: [string, string][] = [
  ["pending", "Order Received"],
  ["awaiting_payment", "Awaiting PayFast Payment"],
  ["pending_eft", "Awaiting EFT Payment (PoP)"],
  ["printed", "Order Processed to Pack"],
  ["packed", "Order Being Packed"],
  ["booked", "Courier to be Booked"],
  ["ready", "Ready for Collection"],
  ["invoiced", "Completed - Deposited / Collected"],
  ["cancelled", "Cancelled"],
];

const STATUS_COLOR: Record<string, string> = {
  awaiting_payment: "#c62828", pending_eft: "#e65100", pending: "#f9a825",
  printed: "#1565c0", packed: "#6a1b9a", booked: "#00838f",
  ready: "#00acc1", collected: "#43a047", invoiced: "#1b5e20", cancelled: "#757575",
};

// Manual Invoice's own status set (2026-08-12, expanded 2026-09-04 to
// mirror Order's pipeline more closely -- Michael: "structure manual
// invoicing the same as normal order"). Still no courier-only steps
// (Courier Booking / Courier Collected) since Manual Invoice has no
// courier leg of its own; everything else lines up with Order's own
// STATUS_CHOICES, including matching codes. Preparing (packed) still
// comes before Payment Confirmed (2026-08-12: "most clients make payment
// when collecting") -- matches ManualInvoice.STATUS_CHOICES order.
const INVOICE_STATUS_CHOICES: [string, string][] = [
  ["created", "Created"],
  ["pending_eft", "Awaiting EFT Payment"],
  ["printed", "Order Printed"],
  ["packed", "Preparing"],
  ["ready", "Ready for Collection"],
  ["payment_confirmed", "Payment Confirmed"],
  ["complete", "Complete"],
  ["cancelled", "Cancelled"],
];

// Payment type dropdown (2026-08-12) -- Michael: "please add the payment
// type too, seperate dropdown" -- separate from status, so staff can record
// HOW an invoice was paid (and mark it received) independently of the
// fulfillment status, since Packed no longer auto-confirms payment.
// 'trade' added 2026-08-12 (Michael: "Add additional payment method to all
// 'Trade/Credit'") -- matches ManualInvoice.PAYMENT_METHOD_CHOICES.
const PAYMENT_TYPE_CHOICES: [string, string][] = [
  ["", "Not received"],
  ["cash", "Cash"],
  ["eft", "EFT"],
  ["card", "Card (Payfast)"],
  ["trade", "Trade-In"],
];

const PAYMENT_TYPE_COLOR: Record<string, string> = {
  "": "#7a2a2a", eft: "#1b5e20", cash: "#1b5e20", card: "#1b5e20", trade: "#6a1b9a",
};

const INVOICE_STATUS_COLOR: Record<string, string> = {
  created: "#546e7a", pending_eft: "#e65100", printed: "#0288d1", packed: "#6a1b9a",
  ready: "#00acc1", payment_confirmed: "#1565c0", complete: "#1b5e20", cancelled: "#757575",
};

// "Due" column (2026-10-30): collection day the customer booked / No Rush,
// or for Pudo the next day it may be sent (KZN + EC Mon-Thu, Western Cape
// Mon-Wed + Fri, see pokemart-api orders/schedule.py).
const dueDay = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d); };
function DueCell({ o }: { o: AdminOrder }) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const fmt = (iso: string) => dueDay(iso).toLocaleDateString("en-ZA", { weekday: "short", day: "numeric", month: "short" });
  if (o.delivery_method === "collection" || o.shipping_method === "collection") {
    if (o.no_rush) return <span style={{ color: "#60a5fa" }}>🐢 No Rush</span>;
    if (!o.collection_date) return <span style={{ color: "#555" }}>No day chosen</span>;
    const diff = Math.round((dueDay(o.collection_date).getTime() - today.getTime()) / 86400000);
    const colour = diff < 0 ? "#dc2626" : diff <= 1 ? "#f59e0b" : "#ccc";
    return <span style={{ color: colour }} title="Collection day booked at checkout">📅 {diff === 0 ? "Today" : diff === 1 ? "Tomorrow" : fmt(o.collection_date)}</span>;
  }
  if (!o.next_send_day) return <span style={{ color: "#555" }}>—</span>;
  const sendToday = dueDay(o.next_send_day).getTime() === today.getTime();
  return <span style={{ color: sendToday ? "#4ade80" : "#ccc" }} title={`Pudo region: ${o.pudo_region}`}>🚚 {sendToday ? "Can send today" : `Send ${fmt(o.next_send_day)}`}{o.pudo_region && o.pudo_region !== "Other" ? ` · ${o.pudo_region}` : ""}</span>;
}

interface AdminOrder {
  id: number; status: string; status_display: string;
  customer_name: string; customer_email: string; customer_phone?: string;
  payment_method: string; payment_method_display: string;
  eft_confirmed: boolean; cash_confirmed: boolean; stripe_payment_intent: string; is_paid: boolean;
  paid_via: string | null;
  total_price: string; discount_percent: string; discount_amount: string; shipping_cost: string;
  shipping_method: string; delivery_method: string;
  waybill_number: string; courier_name: string; courier_tracking_url: string;
  item_count: number; created_at: string;
  pudo_locker_name?: string; pudo_locker_address?: string; pudo_locker_code?: string;
  pudo_shipment_id?: string; pudo_pin?: string; pudo_booking_error?: string;
  parcel_size?: string; shipping_quotes?: Record<string, string>;
  // 2026-10-30 collection calendar / Pudo send days (orders/schedule.py)
  collection_date?: string | null; no_rush?: boolean;
  pudo_region?: string | null; next_send_day?: string | null;
  delivery_address_line1?: string; delivery_address_line2?: string;
  delivery_city?: string; delivery_province?: string; delivery_postal_code?: string;
}

interface ManualInvoice {
  id: number; invoice_number: string; status: string; status_display: string;
  customer_name: string; customer_email: string; customer_phone: string;
  user_id: number | null; user_username: string | null;
  shipping_cost: string; discount_percent: string; discount_amount: string; subtotal: string; total: string;
  item_count: number; payment_received: boolean; payment_method: string; payment_method_display: string;
  created_at: string;
}

interface Paginated<T> { count: number; next: string | null; previous: string | null; results: T[]; }

const card: React.CSSProperties = { background: "#1a1a24", border: "1px solid #2a2a3a", borderRadius: 12, padding: 16 };
// list tables are wide: scroll sideways inside the card on a phone instead of being cut off
const listCard: React.CSSProperties = { ...card, overflowX: "auto" };
const btn: React.CSSProperties = { background: "#12121a", border: "1px solid #2a2a3a", color: "#a0a0b0", borderRadius: 6, padding: "5px 10px", fontSize: 11, cursor: "pointer", textDecoration: "none", display: "inline-block" };
const btnPrimary: React.CSSProperties = { ...btn, background: "#ff6b35", color: "#fff", border: "none", fontWeight: 600 };
const inp: React.CSSProperties = { background: "#12121a", border: "1px solid #2a2a3a", borderRadius: 6, padding: "7px 10px", color: "#fff", fontSize: 12 };

function money(v: string | number) { return `R ${parseFloat(String(v || 0)).toFixed(2)}`; }
function dateFmt(v: string) { return new Date(v).toLocaleString("en-ZA", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }); }

function StatusBadge({ status, label, colors = STATUS_COLOR }: { status: string; label: string; colors?: Record<string, string> }) {
  return (
    // Long pickup wording ("... (24 hours minimum notice for pickup)") is
    // shortened in the table; the full text still shows on hover.
    <span
      title={label}
      style={{ background: colors[status] || "#333", color: "#fff", padding: "2px 8px", borderRadius: 10, fontSize: 10, fontWeight: 700, display: "inline-block", maxWidth: 150, lineHeight: 1.3, whiteSpace: "normal", textAlign: "center" }}
    >
      {label.replace(/\s*\(24 hours.*\)/i, " · Pickup")}
    </span>
  );
}

function Pager({ count, page, setPage, pageSize = 32 }: { count: number; page: number; setPage: (n: number) => void; pageSize?: number }) {
  const pages = Math.max(1, Math.ceil(count / pageSize));
  if (pages <= 1) return null;
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "center", justifyContent: "center", marginTop: 14 }}>
      <button style={btn} disabled={page <= 1} onClick={() => setPage(page - 1)}>← Prev</button>
      <span style={{ color: "#555", fontSize: 12 }}>Page {page} of {pages} ({count} total)</span>
      <button style={btn} disabled={page >= pages} onClick={() => setPage(page + 1)}>Next →</button>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────
// CHANGE DELIVERY (2026-10-13) -- Michael: "customer want to change order from
// 'Collection' to Pudo can you add the ability to Staff section?"
// Prices MUST mirror SHIPPING_OPTIONS in app/checkout/page.tsx (and PUDO_RATES
// in orders/views.py); staff can still type a different price per order.
// ─────────────────────────────────────────────────────────────────────────
const DELIVERY_OPTIONS: { id: string; label: string; price: number }[] = [
  { id: "collection",  label: "Collection (Cash on Collection)",   price: 0 },
  { id: "pudo_locker", label: "Pudo — Locker to Locker (XSmall)",  price: 75 },
  { id: "pudo_kiosk",  label: "Pudo — Locker to Kiosk (XSmall)",   price: 85 },
  { id: "pudo_medium", label: "Pudo — Medium/Tins (Kiosk)",        price: 95 },
  { id: "pudo_door",   label: "Pudo — Locker to Door (XSmall)",    price: 105 },
];

function DeliveryEditor({ order, onSaved }: { order: AdminOrder; onSaved: () => void }) {
  const closed = order.status === "cancelled" || order.status === "invoiced";
  const [open, setOpen] = useState(false);
  const [method, setMethod] = useState(order.shipping_method === "collection" ? "pudo_locker" : (order.shipping_method || "pudo_locker"));
  const [cost, setCost] = useState(String(order.shipping_quotes?.[order.shipping_method === "collection" ? "pudo_locker" : order.shipping_method] ?? DELIVERY_OPTIONS.find((o) => o.id === (order.shipping_method === "collection" ? "pudo_locker" : order.shipping_method))?.price ?? 75));
  const [lockerName, setLockerName] = useState(order.pudo_locker_name || "");
  const [lockerAddr, setLockerAddr] = useState(order.pudo_locker_address || "");
  const [lockerCode, setLockerCode] = useState(order.pudo_locker_code || "");
  const [addr1, setAddr1] = useState(order.delivery_address_line1 || "");
  const [addr2, setAddr2] = useState(order.delivery_address_line2 || "");
  const [city, setCity] = useState(order.delivery_city || "");
  const [province, setProvince] = useState(order.delivery_province || "");
  const [postal, setPostal] = useState(order.delivery_postal_code || "");
  const [payment, setPayment] = useState("eft");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const needsLocker = ["pudo_locker", "pudo_kiosk", "pudo_medium"].includes(method);
  const needsAddress = method === "pudo_door";
  const goingCourier = method !== "collection";
  const needsPayment = goingCourier && order.payment_method === "coc" && !order.is_paid;
  const currentLabel = DELIVERY_OPTIONS.find((o) => o.id === order.shipping_method)?.label || order.shipping_method || "—";
  const oldCost = parseFloat(order.shipping_cost || "0");
  const newCost = parseFloat(cost || "0") || 0;
  const newTotal = parseFloat(order.total_price || "0") - oldCost + newCost;

  const pick = (id: string) => {
    setMethod(id);
    setCost(String(order.shipping_quotes?.[id] ?? DELIVERY_OPTIONS.find((o) => o.id === id)?.price ?? 0));
  };

  const submit = async () => {
    setSaving(true);
    setError("");
    try {
      const res = await authFetch(`/api/orders/${order.id}/delivery/`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          shipping_method: method, shipping_cost: cost,
          pudo_locker_name: lockerName, pudo_locker_address: lockerAddr, pudo_locker_code: lockerCode,
          address_line1: addr1, address_line2: addr2, city, province, postal_code: postal,
          ...(needsPayment ? { payment_method: payment } : {}),
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) { setError(body.error || "Failed to change delivery."); return; }
      setOpen(false);
      onSaved();
    } catch {
      setError("Failed to save — check your connection and try again.");
    } finally { setSaving(false); }
  };

  const lbl: React.CSSProperties = { fontSize: 10, color: "#888", display: "block", marginBottom: 3 };
  return (
    <div style={{ borderTop: "1px solid #2a2a3a", paddingTop: 12, display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
        <span style={{ fontSize: 10, color: "#888" }}>
          Delivery: <strong style={{ color: "#ccc" }}>{currentLabel}</strong>
          {order.pudo_locker_name ? <> — {order.pudo_locker_name}</> : null}
          {" "}· Shipping {money(order.shipping_cost)}
        </span>
        {!closed && (
          <button style={btn} onClick={() => setOpen((v) => !v)}>{open ? "Cancel" : "🚚 Change delivery"}</button>
        )}
      </div>

      {open && (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "flex-end" }}>
            <div>
              <label style={lbl}>New delivery method</label>
              <select style={inp} value={method} onChange={(e) => pick(e.target.value)}>
                {DELIVERY_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.label}{o.price ? ` — R${o.price}` : ""}</option>)}
              </select>
            </div>
            <div>
              <label style={lbl}>Shipping cost (R)</label>
              <input style={{ ...inp, width: 90 }} type="number" min="0" step="0.01" value={cost} onChange={(e) => setCost(e.target.value)} />
            </div>
            {needsPayment && (
              <div>
                <label style={lbl}>Customer will pay by</label>
                <select style={inp} value={payment} onChange={(e) => setPayment(e.target.value)}>
                  <option value="eft">EFT / Bank Transfer</option>
                  <option value="payfast">PayFast</option>
                </select>
              </div>
            )}
          </div>

          {needsLocker && (
            <div>
              <label style={lbl}>Pudo locker / kiosk (pick from the list so the booking gets the locker code)</label>
              <LockerPicker
                value={{ name: lockerName, address: lockerAddr, code: lockerCode }}
                onChange={(v) => { setLockerName(v.name); setLockerAddr(v.address); setLockerCode(v.code); }}
                inputStyle={{ ...inp, width: "100%" }}
              />
            </div>
          )}

          {needsAddress && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
              <div style={{ flex: 1, minWidth: 180 }}><label style={lbl}>Address line 1</label><input style={{ ...inp, width: "100%" }} value={addr1} onChange={(e) => setAddr1(e.target.value)} /></div>
              <div style={{ flex: 1, minWidth: 140 }}><label style={lbl}>Address line 2</label><input style={{ ...inp, width: "100%" }} value={addr2} onChange={(e) => setAddr2(e.target.value)} /></div>
              <div style={{ minWidth: 120 }}><label style={lbl}>City</label><input style={inp} value={city} onChange={(e) => setCity(e.target.value)} /></div>
              <div style={{ minWidth: 120 }}><label style={lbl}>Province</label><input style={inp} value={province} onChange={(e) => setProvince(e.target.value)} /></div>
              <div style={{ width: 90 }}><label style={lbl}>Postal code</label><input style={{ ...inp, width: "100%" }} value={postal} onChange={(e) => setPostal(e.target.value)} /></div>
            </div>
          )}

          <div style={{ fontSize: 11, color: "#a0a0b0" }}>
            Shipping {money(oldCost)} → {money(newCost)} · Order total {money(order.total_price)} → <strong style={{ color: "#fff" }}>{money(newTotal)}</strong>
            {needsPayment && <><br />This order was Cash on Collection (unpaid). It will move to Awaiting {payment === "eft" ? "EFT" : "PayFast"} Payment and the customer gets the status email.</>}
          </div>
          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <button style={btnPrimary} onClick={submit} disabled={saving}>{saving ? "Saving…" : "Apply delivery change"}</button>
            {error && <span style={{ color: "#EF4444", fontSize: 11 }}>{error}</span>}
          </div>
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────
// ORDERS TAB
// ─────────────────────────────────────────────────────────────────────────

// Courier picker (2026-11-08, Michael: "add drop down for Courier on status
// update, Pudo - Collection - then add the tracking url supplied
// automatically"). Picking a courier fills in its tracking page; "Other"
// keeps the old free-text field for anything else.
const PUDO_TRACK_URL = "https://customer.tcglocker.co.za/track";
const COURIERS: { name: string; url: string }[] = [
  { name: "Pudo", url: PUDO_TRACK_URL },
  { name: "Collection", url: "" },
];

function OrderManageRow({ order, onSaved }: { order: AdminOrder; onSaved: () => void }) {
  const [status, setStatus] = useState(order.status);
  const [waybill, setWaybill] = useState(order.waybill_number);
  // Blank courier on a new order: preselect from how the customer chose to receive it.
  const defaultCourier = order.courier_name
    || ((order.shipping_method || "").startsWith("pudo") ? "Pudo" : (order.shipping_method === "collection" || order.delivery_method === "collection") ? "Collection" : "");
  const [courierName, setCourierName] = useState(defaultCourier);
  const [courierUrl, setCourierUrl] = useState(
    order.courier_tracking_url || COURIERS.find((c) => c.name === defaultCourier)?.url || ""
  );
  const [courierOther, setCourierOther] = useState(!!defaultCourier && !COURIERS.some((c) => c.name === defaultCourier));
  const pickCourier = (v: string) => {
    if (v === "__other__") { setCourierOther(true); setCourierName(""); setCourierUrl(""); return; }
    setCourierOther(false);
    setCourierName(v);
    setCourierUrl(COURIERS.find((c) => c.name === v)?.url || "");
  };
  const [note, setNote] = useState("");
  const [eftConfirmed, setEftConfirmed] = useState(order.eft_confirmed);
  const [cashConfirmed, setCashConfirmed] = useState(order.cash_confirmed);
  const [paymentRef, setPaymentRef] = useState(order.stripe_payment_intent);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const save = async () => {
    setSaving(true);
    setError("");
    try {
      const res = await authFetch(`/api/orders/${order.id}/status/`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status, note, waybill_number: waybill, courier_name: courierName, courier_tracking_url: courierUrl,
          eft_confirmed: eftConfirmed, cash_confirmed: cashConfirmed, stripe_payment_intent: paymentRef,
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setError(body.error || "Failed to update.");
        return;
      }
      onSaved();
    } catch {
      setError("Failed to save — check your connection and try again.");
    } finally { setSaving(false); }
  };

  // Pudo (2026-10-28): book now without changing the status / open the waybill PDF.
  const [pudoBusy, setPudoBusy] = useState(false);
  const pudoBook = async () => {
    setPudoBusy(true); setError("");
    try {
      const res = await authFetch(`/api/orders/admin/${order.id}/pudo-book/`, { method: "POST" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) { setError(body.error || "Pudo booking failed."); return; }
      onSaved();
    } catch { setError("Could not reach the server."); } finally { setPudoBusy(false); }
  };
  const pudoWaybill = async () => {
    setPudoBusy(true); setError("");
    try {
      const res = await authFetch(`/api/orders/admin/${order.id}/pudo-waybill/`);
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.url) { setError(body.error || "Could not get the waybill PDF."); return; }
      window.open(body.url, "_blank", "noopener");
    } catch { setError("Could not reach the server."); } finally { setPudoBusy(false); }
  };
  const isLockerOrder = ["pudo_locker", "pudo_kiosk", "pudo_medium"].includes(order.shipping_method);

  return (
    <div style={{ background: "#12121a", border: "1px solid #2a2a3a", borderRadius: 8, padding: 14, marginTop: 6, display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "flex-end" }}>
        <div>
          <label style={{ fontSize: 10, color: "#888", display: "block", marginBottom: 3 }}>Status</label>
          <select style={inp} value={status} onChange={(e) => setStatus(e.target.value)}>
            {STATUS_CHOICES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
        <div>
          <label style={{ fontSize: 10, color: "#888", display: "block", marginBottom: 3 }}>Waybill / Tracking #</label>
          <input style={inp} value={waybill} onChange={(e) => setWaybill(e.target.value)} placeholder="waybill number" />
        </div>
        <div>
          <label style={{ fontSize: 10, color: "#888", display: "block", marginBottom: 3 }}>Courier</label>
          <div style={{ display: "flex", gap: 6 }}>
            <select style={inp} value={courierOther ? "__other__" : courierName} onChange={(e) => pickCourier(e.target.value)}>
              <option value="">Choose...</option>
              {COURIERS.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
              <option value="__other__">Other...</option>
            </select>
            {courierOther && (
              <input style={{ ...inp, width: 130 }} value={courierName} onChange={(e) => setCourierName(e.target.value)} placeholder="Courier name" />
            )}
          </div>
        </div>
        <div>
          <label style={{ fontSize: 10, color: "#888", display: "block", marginBottom: 3 }}>Tracking URL</label>
          <input style={{ ...inp, width: 180 }} value={courierUrl} onChange={(e) => setCourierUrl(e.target.value)} placeholder="https://..." />
        </div>
        <div style={{ flex: 1, minWidth: 160 }}>
          <label style={{ fontSize: 10, color: "#888", display: "block", marginBottom: 3 }}>Note (optional -- included in the customer's status-update email)</label>
          <input style={{ ...inp, width: "100%" }} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Packed with extra care, ships tomorrow" />
        </div>
      </div>

      <div style={{ borderTop: "1px solid #2a2a3a", paddingTop: 12, display: "flex", flexDirection: "column", gap: 10 }}>
        {/* Actual payment method used often differs from what the customer
            selected at checkout -- e.g. selected Cash on Collection but
            actually paid EFT or PayFast on collection (2026-08-14, Michael:
            "need to show customers option selected and then actual payment
            method used"). So the checkout selection is shown as reference
            only; all three confirmation controls are always available
            regardless of it. PayFast stays the one fully-automatic method --
            confirmed purely by a payment ID being present, no separate
            checkbox needed. */}
        <span style={{ fontSize: 10, color: "#888" }}>
          Customer selected at checkout: <strong style={{ color: "#ccc" }}>{order.payment_method_display}</strong>
        </span>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "center" }}>
          <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "#ddd", cursor: "pointer" }}>
            <input type="checkbox" checked={eftConfirmed} onChange={(e) => setEftConfirmed(e.target.checked)} />
            EFT received
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "#ddd", cursor: "pointer" }}>
            <input type="checkbox" checked={cashConfirmed} onChange={(e) => setCashConfirmed(e.target.checked)} />
            Cash received
          </label>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: 11, color: paymentRef ? "#4ade80" : "#888" }}>{paymentRef ? "✅ PayFast confirmed" : "PayFast (automatic)"}</span>
            <input style={{ ...inp, width: 180 }} value={paymentRef} onChange={(e) => setPaymentRef(e.target.value)} placeholder="PF payment ID" />
          </div>
        </div>
      </div>

      {isLockerOrder && (
        <div style={{ borderTop: "1px solid #2a2a3a", paddingTop: 12, display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
          <span style={{ fontSize: 11, color: "#888" }}>Pudo:</span>
          {order.parcel_size && <span style={{ fontSize: 12, color: "#ccc" }}>Parcel: <strong>{order.parcel_size}</strong> ({order.item_count} cards)</span>}
          {order.pudo_shipment_id ? (
            <>
              <span style={{ fontSize: 12, color: "#4ade80" }}>✅ Booked — waybill <strong>{order.waybill_number}</strong>{order.pudo_pin ? <> · drop-off PIN <strong>{order.pudo_pin}</strong></> : null}</span>
              <button style={btn} onClick={pudoWaybill} disabled={pudoBusy}>🖨 Waybill PDF</button>
            </>
          ) : (
            <>
              <span style={{ fontSize: 12, color: order.pudo_locker_code ? "#ccc" : "#f59e0b" }}>
                {order.pudo_locker_code ? `Locker ${order.pudo_locker_code} — books automatically when you set “Courier to be Booked”.` : "No locker code on this order — pick the locker below before booking."}
              </span>
              <button style={btn} onClick={pudoBook} disabled={pudoBusy || !order.pudo_locker_code}>{pudoBusy ? "Booking…" : "📦 Book Pudo now"}</button>
            </>
          )}
          {order.pudo_booking_error && !order.pudo_shipment_id && <span style={{ fontSize: 11, color: "#EF4444" }}>Last attempt: {order.pudo_booking_error}</span>}
        </div>
      )}

      <DeliveryEditor order={order} onSaved={onSaved} />

      <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
        <button style={btnPrimary} onClick={save} disabled={saving}>{saving ? "Saving…" : "Update Order"}</button>
        {error && <span style={{ color: "#EF4444", fontSize: 11 }}>{error}</span>}
      </div>
    </div>
  );
}

// ---- Quick print: "List of Current Orders" (2026-10-19, Michael: "very simple, so I can
// track everyday where I am" -- status, card qty, cell number, area). Fetches EVERY open
// order (all pages, ignores the table's filters), sorted along the status pipeline.
// The area is the delivery city plus the Pudo locker name -- there's no separate suburb field.
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function orderArea(o: AdminOrder): string {
  const parts = [o.delivery_city, o.pudo_locker_name].map((x) => (x || "").trim()).filter(Boolean);
  if (parts.length) return parts.join(" - ");
  if (o.delivery_method === "collection" || o.shipping_method === "collection") return "Collection";
  return (o.delivery_province || "").trim() || "—";
}

async function printCurrentOrders(): Promise<string> {
  const all: AdminOrder[] = [];
  let url: string | null = "/api/orders/admin/?page=1";
  while (url) {
    const res: Response = await authFetch(url);
    if (!res.ok) return "Could not load the orders.";
    const d: Paginated<AdminOrder> = await res.json();
    all.push(...d.results);
    url = d.next ? d.next.replace(/^https?:\/\/[^/]+/, "") : null;
  }
  if (all.length === 0) return "There are no current orders.";
  all.sort((a, b) => b.id - a.id); // plain order-number order (newest first)
  const totalCards = all.reduce((n, o) => n + (o.item_count || 0), 0);
  const stamp = new Date().toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg", dateStyle: "medium", timeStyle: "short" });
  const rows = all.map((o) => `<tr>
      <td>#${o.id}</td><td>${esc(o.customer_name || "—")}</td>
      <td class="st"><span class="pill" style="background:${STATUS_COLOR[o.status] || "#555"}">${esc((o.status_display || "").replace(/\s*\(.*?\)\s*/g, " ").replace(/^Order /, "").trim())}</span></td>
      <td style="text-align:center">${o.item_count}</td>
      <td>${esc(o.customer_phone || "—")}</td><td>${esc(orderArea(o))}</td></tr>`).join("");
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>List of Current Orders</title>
<style>*{box-sizing:border-box} body{font-family:Arial,sans-serif;font-size:13px;color:#000;padding:16px}
h1{font-size:18px;margin:0 0 2px} .sub{color:#555;font-size:11px;margin-bottom:10px}
table{width:100%;border-collapse:collapse} th{background:#eee;text-align:left;padding:5px 8px;font-size:11px;border-bottom:2px solid #999}
td{padding:5px 8px;border-bottom:1px solid #ddd} td.st{white-space:nowrap;width:1%} .pill{display:inline-block;color:#fff;font-size:10px;font-weight:bold;padding:2px 8px;border-radius:10px;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{-webkit-print-color-adjust:exact;print-color-adjust:exact} tfoot td{font-weight:bold;border-top:2px solid #999;border-bottom:none}
@media print{.np{display:none} @page{size:A4;margin:10mm}}</style></head><body>
<button class="np" onclick="window.print()" style="margin-bottom:10px;padding:6px 16px">Print</button>
<h1>List of Current Orders — ${esc(stamp)}</h1><div class="sub">${all.length} orders · ${totalCards} cards</div>
<table><thead><tr><th>Order</th><th>Client</th><th style="width:1%">Status</th><th style="text-align:center">Card Qty</th><th>Cell Phone</th><th>Location</th></tr></thead>
<tbody>${rows}</tbody>
<tfoot><tr><td colspan="3">TOTAL (${all.length} orders)</td><td style="text-align:center">${totalCards}</td><td></td><td></td></tr></tfoot></table>
</body></html>`;
  const w = window.open("", "_blank");
  if (!w) return "Pop-up blocked — allow pop-ups for this site and try again.";
  w.document.open(); w.document.write(html); w.document.close();
  w.focus(); setTimeout(() => w.print(), 300);
  return "";
}

// fixedStatus (2026-12-01): the "Collection Orders" tab reuses this table locked to Ready for Collection.
function OrdersTab({ fixedStatus = "" }: { fixedStatus?: string }) {
  const [printing, setPrinting] = useState(false);
  const [printMsg, setPrintMsg] = useState("");
  const [data, setData] = useState<Paginated<AdminOrder> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [statusState, setStatus] = useState("");
  const status = fixedStatus || statusState;
  const [paid, setPaid] = useState("");
  const [search, setSearch] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState<number | null>(null);
  // "Who needs what when" (2026-10-30): sort by booked collection date.
  const [sortDue, setSortDue] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    const params = new URLSearchParams();
    if (status) params.set("status", status);
    if (paid) params.set("paid", paid);
    if (search) params.set("search", search);
    if (sortDue) params.set("sort", "collection");
    params.set("page", String(page));
    authFetch(`/api/orders/admin/?${params.toString()}`)
      .then((r) => r.json())
      .then((d) => { setData(d); setError(""); })
      .catch((e) => { if (e instanceof SessionExpiredError) setError("Session expired — please log in again."); else setError("Failed to load orders."); })
      .finally(() => setLoading(false));
  }, [status, paid, search, page, sortDue]);

  useEffect(() => { load(); }, [load]);

  const emailInvoice = (id: number) => {
    if (!window.confirm("Email this invoice to the customer? This sends a real email immediately.")) return;
    window.open(`${API_URL}/api/invoice/email/${id}/`, "_blank");
  };

  // One-click Paid toggle for EFT/Cash, right in the table row -- no need
  // to open Manage just to tick "payment received". PayFast isn't
  // clickable here since it's normally confirmed automatically by the
  // webhook; manual override for that lives in Manage instead.
  const [togglingId, setTogglingId] = useState<number | null>(null);
  const togglePaid = async (o: AdminOrder) => {
    if (o.payment_method === "payfast") return;
    const field = o.payment_method === "eft" ? "eft_confirmed" : "cash_confirmed";
    setTogglingId(o.id);
    try {
      const res = await authFetch(`/api/orders/${o.id}/status/`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [field]: !o.is_paid }),
      });
      if (res.ok) load();
    } finally { setTogglingId(null); }
  };

  return (
    <div>
      <div style={{ display: "flex", gap: 10, marginBottom: 16, flexWrap: "wrap", alignItems: "center" }}>
        {fixedStatus ? (
          <span style={{ color: "#00acc1", fontSize: 12, fontWeight: 700 }}>
            Orders Ready for Collection — a reminder email goes to these customers every Wednesday.
          </span>
        ) : (
          <select style={inp} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">Open orders (default, excl. Ready for Collection)</option>
            <option value="__all__" disabled>── or filter by status ──</option>
            {STATUS_CHOICES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        )}
        <select style={inp} value={paid} onChange={(e) => { setPaid(e.target.value); setPage(1); }}>
          <option value="">Any payment status</option>
          <option value="yes">Paid</option>
          <option value="no">Unpaid</option>
        </select>
        <input style={inp} value={searchInput} onChange={(e) => setSearchInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { setSearch(searchInput); setPage(1); } }}
          placeholder="Search customer / waybill…" />
        <button style={btn} onClick={() => { setSearch(searchInput); setPage(1); }}>Search</button>
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "#ccc", cursor: "pointer" }}>
          <input type="checkbox" checked={sortDue} onChange={(e) => { setSortDue(e.target.checked); setPage(1); }} />
          Sort by collection day
        </label>
        {((!fixedStatus && status) || paid || search) && (
          <button style={btn} onClick={() => { setStatus(""); setPaid(""); setSearch(""); setSearchInput(""); setPage(1); }}>Clear filters</button>
        )}
        <button style={{ ...btn, marginLeft: "auto" }} disabled={printing}
          onClick={async () => { setPrinting(true); setPrintMsg(""); try { setPrintMsg(await printCurrentOrders()); } catch { setPrintMsg("Could not print — please try again."); } finally { setPrinting(false); } }}>
          {printing ? "Preparing…" : "🖨 Print current orders"}
        </button>
      </div>
      {printMsg && <div style={{ color: "#EF4444", fontSize: 12, marginBottom: 10 }}>{printMsg}</div>}

      {error && <div style={{ color: "#EF4444", fontSize: 13, marginBottom: 12 }}>{error}</div>}
      {loading ? (
        <div style={{ color: "#555", fontSize: 13 }}>Loading orders…</div>
      ) : !data || data.results.length === 0 ? (
        <div style={{ color: "#555", fontSize: 13 }}>No orders match these filters.</div>
      ) : (
        <div style={listCard}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr style={{ borderBottom: "2px solid #2a2a3a" }}>
                {["Order", "Customer", "Status", "Due", "Paid", "Total", "Discount", "Shipping", "Items", "Date"].map((h) => (
                  <th key={h} style={{ textAlign: "left", padding: "6px 8px", fontSize: 10, color: "#888", textTransform: "uppercase" }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.results.map((o) => (
                <Fragment key={o.id}>
                  <tr>
                    <td style={{ padding: "8px", fontSize: 12 }}>
                      <a href={`${API_URL}/admin/orders/order/${o.id}/change/`} target="_blank" rel="noreferrer" style={{ color: "#ff6b35", fontWeight: 700 }}>#{o.id}</a>
                    </td>
                    <td style={{ padding: "8px", fontSize: 12, color: "#ddd" }}>{o.customer_name}<div style={{ color: "#555", fontSize: 10 }}>{o.customer_email}</div></td>
                    <td style={{ padding: "8px" }}><StatusBadge status={o.status} label={o.status_display} /></td>
                    <td style={{ padding: "8px", fontSize: 11, whiteSpace: "nowrap" }}><DueCell o={o} /></td>
                    <td style={{ padding: "8px", fontSize: 12 }}>
                      {o.payment_method === "payfast" ? (
                        o.is_paid ? <span style={{ color: "#4ade80" }}>✅ {o.paid_via || o.payment_method_display}</span> : <span style={{ color: "#dc2626" }}>❌ {o.payment_method_display}</span>
                      ) : (
                        <button
                          onClick={() => togglePaid(o)}
                          disabled={togglingId === o.id}
                          title={o.is_paid && o.paid_via && o.paid_via !== o.payment_method_display ? `Selected ${o.payment_method_display}, paid via ${o.paid_via} — click Manage for details` : "Click to toggle payment confirmation"}
                          style={{
                            background: "transparent", border: "none", cursor: togglingId === o.id ? "wait" : "pointer",
                            padding: 0, font: "inherit", color: o.is_paid ? "#4ade80" : "#dc2626",
                          }}
                        >
                          {togglingId === o.id ? "…" : o.is_paid ? "✅" : "❌"} {o.is_paid ? (o.paid_via || o.payment_method_display) : o.payment_method_display}
                        </button>
                      )}
                    </td>
                    <td style={{ padding: "8px", fontSize: 12, fontWeight: 700, color: "#fff" }}>{money(o.total_price)}</td>
                    <td style={{ padding: "8px", fontSize: 11, color: "#4ade80" }}>{parseFloat(o.discount_amount) > 0 ? `-${money(o.discount_amount)}` : "-"}</td>
                    <td style={{ padding: "8px", fontSize: 11, color: "#888" }}>{o.shipping_method}</td>
                    <td style={{ padding: "8px", fontSize: 12, color: "#888" }}>{o.item_count}</td>
                    <td style={{ padding: "8px", fontSize: 11, color: "#888" }}>{dateFmt(o.created_at)}</td>
                  </tr>
                  {/* Action buttons run across the bottom of each order (2026-11-11, Michael: the right-hand column made the rows too tall) */}
                  <tr style={{ borderBottom: "1px solid #2a2a3a" }}>
                    <td colSpan={10} style={{ padding: "0 8px 10px" }}>
                      <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                        <button style={btn} onClick={() => setExpanded(expanded === o.id ? null : o.id)}>{expanded === o.id ? "Close" : "Manage"}</button>
                        <a style={btn} href={`${API_URL}/api/print/order/${o.id}/`} target="_blank" rel="noreferrer">🖨 Pull Sheet</a>
                        <a style={btn} href={`${API_URL}/api/print/invoice/${o.id}/`} target="_blank" rel="noreferrer">📄 Invoice</a>
                        <a style={btn} href={`${API_URL}/api/print/label/${o.id}/`} target="_blank" rel="noreferrer">🏷 Label</a>
                        <button style={btn} title="40x30 mm tag for the Volkano label printer (open in Labelnize > Image Printing)" onClick={async () => { const m = await shareLabelPng(`/api/orders/admin/${o.id}/label/`, `label-order-${o.id}.png`); if (m) alert(m); }}>🏷 Tag 40×30</button>
                        <button style={btn} title="14x40 mm Thank-you sticker with the customer's name (lying down). Shift-click for the standing version." onClick={async (e) => { const m = await shareLabelPng(`/api/orders/admin/${o.id}/thankyou/${e.shiftKey ? "?portrait=1" : ""}`, `thankyou-order-${o.id}.png`); if (m) alert(m); }}>💌 Thank-you 14×40</button>
                        <button style={btn} title="40x30 mm Thank-you sticker: big logo, THANK YOU! and the customer's first name." onClick={async () => { const m = await shareLabelPng(`/api/orders/admin/${o.id}/thankyou/?size=40x30`, `thankyou-40x30-order-${o.id}.png`); if (m) alert(m); }}>💌 Thank-you 40×30</button>
                        {o.payment_method === "coc" && <button style={btn} title="40x30 mm Cash-on-Collection sticker: order # and the amount still to pay." onClick={async () => { const m = await shareLabelPng(`/api/orders/admin/${o.id}/coc-label/`, `coc-order-${o.id}.png`); if (m) alert(m); }}>💵 COC 40×30</button>}
                        <button style={btn} title="Use some of this customer's store credit on this order (e.g. an order placed before store credit existed)."
                          onClick={async () => {
                            try {
                              const g = await authFetch(`/api/orders/admin/${o.id}/store-credit/`);
                              const st = await g.json();
                              if (!g.ok) { alert(st.error || "Could not load store credit"); return; }
                              const maxUse = Math.min(parseFloat(st.balance) + parseFloat(st.applied), parseFloat(st.total));
                              const input = window.prompt(
                                `${st.customer} has R${st.balance} store credit.\nOrder total R${st.total}, credit already used R${st.applied}.\n\nTotal store credit to use on this order (max R${maxUse.toFixed(2)}, 0 returns it):`,
                                maxUse.toFixed(2));
                              if (input === null) return;
                              const r = await authFetch(`/api/orders/admin/${o.id}/store-credit/`, {
                                method: "POST", headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({ amount: input.replace(",", ".").replace(/[^0-9.]/g, "") }),
                              });
                              const d = await r.json();
                              alert(r.ok ? `${d.note}\nCustomer balance now R${d.balance}. Amount still due on the order: R${d.amount_due}.` : (d.error || "Failed"));
                              if (r.ok) load();
                            } catch { alert("Network error."); }
                          }}>💳 Store credit</button>
                        <button style={btn} onClick={() => emailInvoice(o.id)}>✉️ Email</button>
                      </div>
                    </td>
                  </tr>
                  {expanded === o.id && (
                    <tr>
                      <td colSpan={10} style={{ padding: "0 8px 10px" }}>
                        <OrderManageRow order={o} onSaved={() => { setExpanded(null); load(); }} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
          <Pager count={data.count} page={page} setPage={setPage} />
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────
// MANUAL INVOICES TAB
// ─────────────────────────────────────────────────────────────────────────

function InvoicesTab() {
  const [data, setData] = useState<Paginated<ManualInvoice> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [invStatus, setInvStatus] = useState("");
  const [paymentReceived, setPaymentReceived] = useState("");
  const [search, setSearch] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [page, setPage] = useState(1);
  const [savingId, setSavingId] = useState<number | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    const params = new URLSearchParams();
    if (invStatus) params.set("status", invStatus);
    if (paymentReceived) params.set("payment_received", paymentReceived);
    if (search) params.set("search", search);
    params.set("page", String(page));
    authFetch(`/api/orders/admin/manual-invoices/?${params.toString()}`)
      .then((r) => r.json())
      .then((d) => { setData(d); setError(""); })
      .catch((e) => { if (e instanceof SessionExpiredError) setError("Session expired — please log in again."); else setError("Failed to load manual invoices."); })
      .finally(() => setLoading(false));
  }, [invStatus, paymentReceived, search, page]);

  useEffect(() => { load(); }, [load]);

  const emailInvoice = (id: number, invoiceNumber: string) => {
    if (!window.confirm(`Email invoice ${invoiceNumber} to the customer? This sends a real email immediately.`)) return;
    window.open(`${API_URL}/admin/orders/manualinvoice/${id}/manual-invoice-email/`, "_blank");
  };

  const updateStatus = async (id: number, newStatus: string) => {
    setSavingId(id);
    try {
      const res = await authFetch(`/api/orders/admin/manual-invoices/${id}/status/`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: newStatus }),
      });
      if (res.ok) load();
    } finally { setSavingId(null); }
  };

  const updatePaymentType = async (id: number, method: string) => {
    setSavingId(id);
    try {
      const res = await authFetch(`/api/orders/admin/manual-invoices/${id}/status/`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        // Picking an actual method (EFT/Cash/Card) means it's been received;
        // reverting to "Not received" un-ticks payment_received too, rather
        // than leaving the two fields out of sync.
        body: JSON.stringify({ payment_method: method, payment_received: !!method }),
      });
      if (res.ok) load();
    } finally { setSavingId(null); }
  };

  return (
    <div>
      <div style={{ display: "flex", gap: 10, marginBottom: 16, flexWrap: "wrap", alignItems: "center" }}>
        <a style={btnPrimary} href={`${API_URL}/admin/orders/manualinvoice/pos/`} target="_blank" rel="noreferrer">+ New Manual Invoice</a>
        <select style={inp} value={invStatus} onChange={(e) => { setInvStatus(e.target.value); setPage(1); }}>
          <option value="">Open invoices (default)</option>
          <option value="__all__" disabled>── or filter by status ──</option>
          {INVOICE_STATUS_CHOICES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <select style={inp} value={paymentReceived} onChange={(e) => { setPaymentReceived(e.target.value); setPage(1); }}>
          <option value="">Any payment status</option>
          <option value="true">Payment received</option>
          <option value="false">Payment pending</option>
        </select>
        <input style={inp} value={searchInput} onChange={(e) => setSearchInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { setSearch(searchInput); setPage(1); } }}
          placeholder="Search customer / invoice #…" />
        <button style={btn} onClick={() => { setSearch(searchInput); setPage(1); }}>Search</button>
        {(invStatus || paymentReceived || search) && (
          <button style={btn} onClick={() => { setInvStatus(""); setPaymentReceived(""); setSearch(""); setSearchInput(""); setPage(1); }}>Clear filters</button>
        )}
      </div>

      {error && <div style={{ color: "#EF4444", fontSize: 13, marginBottom: 12 }}>{error}</div>}
      {loading ? (
        <div style={{ color: "#555", fontSize: 13 }}>Loading manual invoices…</div>
      ) : !data || data.results.length === 0 ? (
        <div style={{ color: "#555", fontSize: 13 }}>No manual invoices match these filters.</div>
      ) : (
        <div style={listCard}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr style={{ borderBottom: "2px solid #2a2a3a" }}>
                {["Invoice", "Customer", "Status", "Items", "Discount", "Shipping", "Total", "Payment", "Date", ""].map((h) => (
                  <th key={h} style={{ textAlign: "left", padding: "6px 8px", fontSize: 10, color: "#888", textTransform: "uppercase" }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.results.map((inv) => (
                <tr key={inv.id} style={{ borderBottom: "1px solid #2a2a3a" }}>
                  <td style={{ padding: "8px", fontSize: 12 }}>
                    <a href={`${API_URL}/admin/orders/manualinvoice/${inv.id}/change/`} target="_blank" rel="noreferrer" style={{ color: "#ff6b35", fontWeight: 700 }}>{inv.invoice_number}</a>
                  </td>
                  <td style={{ padding: "8px", fontSize: 12, color: "#ddd" }}>
                    {inv.customer_name}
                    {inv.user_username && (
                      <span style={{ background: "#17332444", border: "1px solid #2fbf71", color: "#4ade80", borderRadius: 4, padding: "1px 5px", fontSize: 9, fontWeight: 700, marginLeft: 6 }}>
                        🔗 @{inv.user_username}
                      </span>
                    )}
                    <div style={{ color: "#555", fontSize: 10 }}>{inv.customer_email}</div>
                  </td>
                  <td style={{ padding: "8px" }}>
                    <select
                      value={inv.status}
                      disabled={savingId === inv.id}
                      onChange={(e) => updateStatus(inv.id, e.target.value)}
                      style={{
                        background: INVOICE_STATUS_COLOR[inv.status] || "#333", color: "#fff", border: "none",
                        borderRadius: 10, padding: "3px 6px", fontSize: 10, fontWeight: 700, cursor: savingId === inv.id ? "wait" : "pointer",
                      }}
                    >
                      {INVOICE_STATUS_CHOICES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                    </select>
                  </td>
                  <td style={{ padding: "8px", fontSize: 12, color: "#888" }}>{inv.item_count}</td>
                  <td style={{ padding: "8px", fontSize: 11, color: "#4ade80" }}>{parseFloat(inv.discount_amount) > 0 ? `-${money(inv.discount_amount)} (${inv.discount_percent}%)` : "-"}</td>
                  <td style={{ padding: "8px", fontSize: 11, color: "#888" }}>{money(inv.shipping_cost)}</td>
                  <td style={{ padding: "8px", fontSize: 12, fontWeight: 700, color: "#fff" }}>{money(inv.total)}</td>
                  <td style={{ padding: "8px" }}>
                    <select
                      value={inv.payment_method}
                      disabled={savingId === inv.id}
                      onChange={(e) => updatePaymentType(inv.id, e.target.value)}
                      style={{
                        background: PAYMENT_TYPE_COLOR[inv.payment_method] || "#7a2a2a", color: "#fff", border: "none",
                        borderRadius: 10, padding: "3px 6px", fontSize: 10, fontWeight: 700, cursor: savingId === inv.id ? "wait" : "pointer",
                      }}
                    >
                      {PAYMENT_TYPE_CHOICES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                    </select>
                  </td>
                  <td style={{ padding: "8px", fontSize: 11, color: "#888" }}>{dateFmt(inv.created_at)}</td>
                  <td style={{ padding: "8px", whiteSpace: "nowrap" }}>
                    <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                      {/* Edit Items only while status is Created (2026-08-18,
                          Michael: "add or remove items... only while order is
                          'Created' status") -- backend also refuses to serve/
                          save the screen otherwise, this just hides the link. */}
                      {inv.status === "created" && (
                        <a style={{ ...btn, background: "#6a1b9a", color: "#fff", border: "none" }} href={`${API_URL}/admin/orders/manualinvoice/${inv.id}/manual-invoice-pos-edit/`} target="_blank" rel="noreferrer">✏️ Edit Items</a>
                      )}
                      <a style={btn} href={`${API_URL}/admin/orders/manualinvoice/${inv.id}/manual-invoice-pull-sheet/`} target="_blank" rel="noreferrer">🖨 Pull Sheet</a>
                      <a style={btn} href={`${API_URL}/admin/orders/manualinvoice/${inv.id}/manual-invoice-print/`} target="_blank" rel="noreferrer">📄 Invoice</a>
                      <a style={btn} href={`${API_URL}/admin/orders/manualinvoice/${inv.id}/manual-invoice-pdf/`} target="_blank" rel="noreferrer">⬇ PDF</a>
                      <button style={btn} title="40x30 mm tag for the Volkano label printer (open in Labelnize > Image Printing)" onClick={async () => { const m = await downloadLabelPng(`/api/orders/admin/manual-invoices/${inv.id}/label/`, `label-${inv.invoice_number}.png`); if (m) alert(m); }}>🏷 Tag 40×30</button>
                      <button style={btn} title="14x40 mm Thank-you sticker with the customer's first name. Shift-click for the standing version." onClick={async (e) => { const m = await downloadLabelPng(`/api/orders/admin/manual-invoices/${inv.id}/thankyou/${e.shiftKey ? "?portrait=1" : ""}`, `thankyou-${inv.invoice_number}.png`); if (m) alert(m); }}>💌 Thank-you 14×40</button>
                      <button style={btn} title="40x30 mm Thank-you sticker: big logo, THANK YOU! and the customer's first name." onClick={async () => { const m = await downloadLabelPng(`/api/orders/admin/manual-invoices/${inv.id}/thankyou/?size=40x30`, `thankyou-40x30-${inv.invoice_number}.png`); if (m) alert(m); }}>💌 Thank-you 40×30</button>
                      <button style={btn} onClick={() => emailInvoice(inv.id, inv.invoice_number)}>✉️ Email</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pager count={data.count} page={page} setPage={setPage} />
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────

export default function StaffOrdersPage() {
  const [tab, setTab] = useState<"orders" | "collection" | "invoices" | "buying" | "tradeday" | "claimsale" | "pull" | "coupons" | "sales" | "bucks" | "auctions">("orders");
  const [isStaff, setIsStaff] = useState<boolean | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem("user");
      const user = raw ? JSON.parse(raw) : null;
      setIsStaff(!!(user && (user.is_staff || user.is_superuser)));
    } catch { setIsStaff(false); }
  }, []);

  if (isStaff === null) return null;

  if (!isStaff) {
    return (
      <div style={{ maxWidth: 500, margin: "80px auto", padding: "0 1.5rem", textAlign: "center" }}>
        <div style={{ color: "#a0a0b0", marginBottom: 16 }}>Staff access only.</div>
        <Link href="/auth/login" style={{ color: "#ff6b35", textDecoration: "none", fontWeight: 600 }}>Sign in</Link>
      </div>
    );
  }

  return (
    <div style={{ minHeight: "100vh", background: "#0e0e16", padding: "32px 20px" }}>
      <div style={{ maxWidth: "1200px", margin: "0 auto" }}>
        <div style={{ marginBottom: 20 }}>
          <h1 style={{ color: "#fff", fontSize: 22, fontWeight: 700, margin: 0 }}>Orders</h1>
          <p style={{ color: "#555", fontSize: 12, marginTop: 4 }}>
            Status updates, Pull Sheets, and Invoices for real orders and manual invoices.{" "}
            Print/PDF/Email actions open in a new tab and need you to be logged into{" "}
            <a href={`${API_URL}/admin/`} target="_blank" rel="noreferrer" style={{ color: "#ff6b35" }}>Django admin</a> in this browser.
            {" · "}<a href={`${API_URL}/admin/store-overview/`} target="_blank" rel="noreferrer" style={{ color: "#ff6b35" }}>Store Overview →</a>
            {" · "}<Link href="/staff/calendar" style={{ color: "#ff6b35" }}>Calendar →</Link>
            {" · "}<Link href="/staff/checklists" style={{ color: "#ff6b35" }}>Customer Collections →</Link>
            {" · "}<Link href="/staff/announcements" style={{ color: "#ff6b35" }}>Restocks & Announcements →</Link>
            {" · "}<Link href="/staff/users" style={{ color: "#ff6b35" }}>Users →</Link>
          </p>
        </div>

        {/* wraps onto extra lines so every tab (incl. Trade Day) is reachable on a phone */}
        <div style={{ display: "flex", gap: 8, marginBottom: 20, flexWrap: "wrap" }}>
          {(["orders", "pull", "collection", "invoices", "buying", "tradeday", "claimsale", "coupons", "sales", "bucks", "auctions"] as const).map((t) => (
            <button key={t} onClick={() => setTab(t)} style={{
              background: tab === t ? "#ff6b35" : "transparent",
              border: `1px solid ${tab === t ? "#ff6b35" : "#2a2a3a"}`,
              color: tab === t ? "#fff" : "#a0a0b0",
              padding: "9px 18px", borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: "pointer",
            }}>
              {t === "orders" ? "📦 Orders" : t === "pull" ? "📋 Pull Sheet" : t === "coupons" ? "🎟 Coupons" : t === "sales" ? "🔥 Sales" : t === "bucks" ? "⭐ Bulk Bucks" : t === "auctions" ? "🔨 Auctions" : t === "collection" ? "📬 Collection Orders" : t === "invoices" ? "🧾 Manual Invoices" : t === "buying" ? "🛒 Buying Invoices" : t === "claimsale" ? "🙋 Claim Sale" : "🎒 Trade Day"}
            </button>
          ))}
        </div>

        {tab === "orders" ? <OrdersTab key="orders" /> : tab === "pull" ? <PullSheetTab /> : tab === "coupons" ? <CouponsTab /> : tab === "sales" ? <SalesTab /> : tab === "bucks" ? <BulkBucksTab /> : tab === "auctions" ? <AuctionsTab /> : tab === "collection" ? <OrdersTab key="collection" fixedStatus="ready" /> : tab === "invoices" ? <InvoicesTab /> : tab === "buying" ? <BuyingTab /> : tab === "claimsale" ? <ClaimSaleTab /> : <TradeDayTab />}
      </div>
    </div>
  );
}
