"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { authFetch, SessionExpiredError } from "@/lib/api";
import { shareLabelPng } from "@/lib/downloadLabel";

// Live Pull Sheet (2026-12-07): tick cards off on screen instead of printing the pull sheet. A card you can't
// find is recorded as Missing (site stock set to 0) and can then be refunded as store credit (if the customer
// already paid) or simply taken off the order total (if not). Data: /api/orders/admin/pull-sheet/[<order_id>/].

interface Line {
  id: number; name: string; set_name: string; set_code: string; era: string; card_number: string; variant: string;
  variant_label: string; supertype: string; image_url: string; quantity: number; pulled_qty: number; price: string; box: string;
  pull_status: "pending" | "pulled" | "missing" | "refunded"; pull_note: string; refunded_amount: string;
}
interface Sheet {
  order_id: number; customer: string; status: string; status_label: string; payment_method: string; paid: boolean;
  delivery_method: string; total_price: string; customer_note: string; internal_note: string;
  lines: Line[]; done: number; total: number; refund_credited?: boolean;
}
interface Row { order_id: number; customer: string; status_label: string; lines: number; done: number; missing: number }

const R = (v: string | number) => `R${Number(v).toFixed(2)}`;
const card: React.CSSProperties = { background: "#16161f", border: "1px solid #2a2a3a", borderRadius: 10, padding: 12 };
const btn = (bg: string): React.CSSProperties => ({
  background: bg, border: "none", color: "#fff", padding: "10px 14px", borderRadius: 8, fontSize: 13, fontWeight: 700, cursor: "pointer",
});

export default function PullSheetTab() {
  const [rows, setRows] = useState<Row[]>([]);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const fail = (e: unknown, fallback: string) =>
    setError(e instanceof SessionExpiredError ? "Session expired — please log in again." : fallback);

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch("/api/orders/admin/pull-sheet/");
      const d = await res.json();
      setRows(d.orders || []); setError("");
    } catch (e) { fail(e, "Failed to load orders."); } finally { setLoading(false); }
  }, []);
  useEffect(() => { loadList(); }, [loadList]);

  const open = async (id: number) => {
    setLoading(true); setMsg("");
    try {
      const res = await authFetch(`/api/orders/admin/pull-sheet/${id}/`);
      setSheet(await res.json()); setError("");
    } catch (e) { fail(e, "Failed to load the pull sheet."); } finally { setLoading(false); }
  };

  // Instant feedback (2026-12-08, Michael: "Pulled takes very long to change to Undo"): the simple actions update
  // the screen immediately and the server answer only reconciles. Out-of-order answers are ignored via `seq`.
  const seq = useRef(0);
  const optimistic = (sh: Sheet, action: string, item?: Line, extra: Record<string, unknown> = {}): Sheet | null => {
    if (!["pulled", "pending", "count", "pull_all"].includes(action)) return null;
    const lines = sh.lines.map((l) => {
      if (action === "pull_all") return l.pull_status === "pending" ? { ...l, pull_status: "pulled" as const, pulled_qty: l.quantity } : l;
      if (!item || l.id !== item.id) return l;
      if (action === "pulled") return { ...l, pull_status: "pulled" as const, pulled_qty: l.quantity };
      if (action === "pending") return { ...l, pull_status: "pending" as const, pulled_qty: extra.reset === false ? l.pulled_qty : 0 };
      const n = Math.max(0, Math.min(Number(extra.qty), l.quantity));
      return { ...l, pulled_qty: n, pull_status: (n >= l.quantity ? "pulled" : "pending") as Line["pull_status"] };
    });
    return { ...sh, lines, done: lines.filter((l) => l.pull_status !== "pending").length };
  };

  const act = async (action: string, item?: Line, note?: string, extra: Record<string, unknown> = {}) => {
    if (!sheet) return;
    const fast = ["pulled", "pending", "count", "pull_all"].includes(action);
    if (!fast && busy) return;
    const before = sheet;
    const guess = optimistic(sheet, action, item, extra);
    if (guess) setSheet(guess);
    const mine = ++seq.current;
    if (!fast) setBusy(true);
    setMsg("");
    try {
      const res = await authFetch(`/api/orders/admin/pull-sheet/${sheet.order_id}/`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, item_id: item?.id, note, ...extra }),
      });
      const d = await res.json();
      if (!res.ok) { setError(d.error || "Failed."); if (guess && mine === seq.current) setSheet(before); }
      else {
        if (mine === seq.current) setSheet(d);
        setError("");
        if (action === "refund") setMsg(d.refund_credited
          ? `Refunded ${R(Number(item!.price) * shortOf(item!))} as store credit.`
          : `Taken off the order total (${R(Number(item!.price) * shortOf(item!))}) — customer hadn't paid yet.`);
      }
    } catch (e) { fail(e, "Action failed — check your connection."); if (guess && mine === seq.current) setSheet(before); }
    finally { if (!fast) setBusy(false); }
  };

  const shortOf = (l: Line) => Math.max(l.quantity - l.pulled_qty, 1);
  const missing = (l: Line) => {
    const note = window.prompt(`Record ${shortOf(l)} of "${l.name}" as missing${l.pulled_qty ? ` (you found ${l.pulled_qty} of ${l.quantity})` : ""}? Site stock goes to 0. Optional note:`, l.pull_note || "");
    if (note !== null) act("missing", l, note);
  };
  const refund = (l: Line) => {
    const n = shortOf(l);
    const v = R(Number(l.price) * n);
    const how = sheet?.paid ? `${v} goes to the customer as store credit` : `${v} comes off the order total (not paid yet)`;
    if (window.confirm(`Refund ${n}× ${l.name}?\n\n${how}.\nThis cannot be undone here.`)) act("refund", l);
  };

  if (!sheet) {
    return (
      <div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <div style={{ color: "#a0a0b0", fontSize: 13 }}>Orders to pull — tap one to open its live pull sheet.</div>
          <button onClick={loadList} style={btn("#2a2a3a")}>↻ Refresh</button>
        </div>
        {error && <div style={{ color: "#ff6b6b", marginBottom: 10 }}>{error}</div>}
        {loading ? <div style={{ color: "#a0a0b0" }}>Loading…</div> : rows.length === 0 ? (
          <div style={{ color: "#a0a0b0" }}>Nothing waiting to be pulled.</div>
        ) : (
          <div style={{ display: "grid", gap: 8 }}>
            {rows.map((r) => (
              <button key={r.order_id} onClick={() => open(r.order_id)} style={{ ...card, textAlign: "left", cursor: "pointer", color: "#fff" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                  <b>#{r.order_id} · {r.customer}</b>
                  <span style={{ color: r.done === r.lines ? "#4ade80" : "#ffb347", fontWeight: 700 }}>{r.done}/{r.lines} pulled</span>
                </div>
                <div style={{ color: "#a0a0b0", fontSize: 12, marginTop: 4 }}>
                  {r.status_label}{r.missing ? ` · ${r.missing} missing` : ""}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  // group by era + set, same order as the paper sheet
  const groups: { key: string; title: string; lines: Line[] }[] = [];
  for (const l of sheet.lines) {
    const key = `${l.era}|${l.set_code}|${l.set_name}`;
    let g = groups[groups.length - 1];
    if (!g || g.key !== key) { g = { key, title: l.set_name ? `${l.set_name}${l.era ? " · " + l.era : ""}` : "Other items", lines: [] }; groups.push(g); }
    g.lines.push(l);
  }
  const pct = sheet.total ? Math.round((sheet.done / sheet.total) * 100) : 0;
  const allDone = sheet.total > 0 && sheet.done === sheet.total;
  const hasPending = sheet.lines.some((l) => l.pull_status === "pending");

  return (
    <div>
      <button onClick={() => { setSheet(null); loadList(); }} style={{ ...btn("#2a2a3a"), marginBottom: 12 }}>← All orders</button>
      <div style={{ ...card, marginBottom: 12 }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", color: "#fff" }}>
          <b style={{ fontSize: 16 }}>Order #{sheet.order_id} · {sheet.customer}</b>
          <span style={{ color: "#a0a0b0", fontSize: 13 }}>
            {sheet.status_label} · {sheet.paid ? "Paid" : "Not paid yet"} · {R(sheet.total_price)}
          </span>
        </div>
        {sheet.customer_note && <div style={{ color: "#ffb347", fontSize: 12, marginTop: 6 }}>Customer note: {sheet.customer_note}</div>}
        <div style={{ background: "#0e0e16", borderRadius: 6, height: 10, marginTop: 10, overflow: "hidden" }}>
          <div style={{ width: `${pct}%`, height: "100%", background: allDone ? "#4ade80" : "#ff6b35", transition: "width .2s" }} />
        </div>
        <div style={{ color: "#a0a0b0", fontSize: 12, marginTop: 4 }}>{sheet.done}/{sheet.total} lines done ({pct}%)</div>
        {hasPending && <button disabled={busy} onClick={() => window.confirm("Mark every remaining line as pulled?") && act("pull_all")} style={{ ...btn("#2563eb"), marginTop: 8 }}>✓ Mark all remaining as pulled</button>}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
          {([["💌 Thank-you 40×30", `/api/orders/admin/${sheet.order_id}/thankyou/?size=40x30`, `thankyou-40x30-order-${sheet.order_id}.png`],
             ["💌 Thank-you 14×40", `/api/orders/admin/${sheet.order_id}/thankyou/`, `thankyou-order-${sheet.order_id}.png`],
             ["🏷 Tag 40×30", `/api/orders/admin/${sheet.order_id}/label/`, `label-order-${sheet.order_id}.png`],
             ...(sheet.payment_method === "coc" ? [["💵 COC 40×30", `/api/orders/admin/${sheet.order_id}/coc-label/`, `coc-order-${sheet.order_id}.png`]] : [])] as unknown as [string, string, string][]).map(([t, path, fn]) => (
            <button key={t} onClick={async () => { const m = await shareLabelPng(path, fn); if (m) setError(m); }} style={{ ...btn("#2a2a3a"), padding: "10px 14px" }}>📲 {t}</button>
          ))}
        </div>
        {allDone && <div style={{ color: "#4ade80", fontWeight: 700, marginTop: 8 }}>✓ All lines done — order moved to “{sheet.status_label}”.</div>}
      </div>
      {error && <div style={{ color: "#ff6b6b", marginBottom: 10 }}>{error}</div>}
      {msg && <div style={{ color: "#4ade80", marginBottom: 10 }}>{msg}</div>}

      {groups.map((g) => (
        <div key={g.key} style={{ marginBottom: 16 }}>
          <div style={{ color: "#ff6b35", fontWeight: 700, fontSize: 13, margin: "0 0 6px" }}>{g.title}</div>
          <div style={{ display: "grid", gap: 8 }}>
            {g.lines.map((l) => {
              const st = l.pull_status;
              const bg = st === "pulled" ? "#12261a" : st === "missing" ? "#2a1f10" : st === "refunded" ? "#2a1414" : "#16161f";
              return (
                <div key={l.id} style={{ ...card, background: bg, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                  {l.image_url ? <img src={l.image_url} alt="" style={{ width: 48, height: 67, objectFit: "cover", borderRadius: 4 }} /> : <div style={{ width: 48, height: 67, background: "#0e0e16", borderRadius: 4 }} />}
                  <div style={{ flex: 1, minWidth: 160, color: "#fff" }}>
                    <div style={{ fontWeight: 700, textDecoration: st === "pulled" ? "line-through" : "none" }}>
                      {l.quantity > 1 && <span style={{ color: "#ff6b35" }}>{l.quantity}× </span>}{l.name}
                    </div>
                    <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap", marginTop: 2 }}>
                      {l.card_number && <span style={{ color: "#fff", fontSize: 22, fontWeight: 800 }}>#{l.card_number}</span>}
                      {l.variant_label && <span style={{ color: l.variant === "N" ? "#e5e7eb" : "#fbbf24", fontSize: 16, fontWeight: 800, background: "#0e0e16", border: "1px solid #2a2a3a", borderRadius: 6, padding: "1px 8px" }}>{l.variant_label}</span>}
                    </div>
                    <div style={{ color: "#a0a0b0", fontSize: 12 }}>
                      {R(l.price)}
                      {l.box && <b style={{ color: "#fff", fontSize: 13 }}> · {l.box}</b>}
                    </div>
                    {l.quantity > 1 && <div style={{ color: l.pulled_qty >= l.quantity ? "#4ade80" : "#ffb347", fontSize: 13, fontWeight: 700 }}>Counted {l.pulled_qty} of {l.quantity}</div>}
                    {st === "missing" && <div style={{ color: "#ffb347", fontSize: 12 }}>Missing {shortOf(l)}{l.pull_note ? ` — ${l.pull_note}` : ""}</div>}
                    {st === "refunded" && <div style={{ color: "#ff8080", fontSize: 12 }}>Refunded {R(l.refunded_amount)}{l.pull_note ? ` — ${l.pull_note}` : ""}</div>}
                  </div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {l.quantity > 1 && (st === "pending" || st === "pulled") && <>
                      <button disabled={l.pulled_qty <= 0} onClick={() => act("count", l, "", { qty: l.pulled_qty - 1 })} style={{ ...btn("#2a2a3a"), minWidth: 44, fontSize: 18 }}>−</button>
                      <div style={{ color: "#fff", fontWeight: 800, fontSize: 18, minWidth: 54, textAlign: "center", alignSelf: "center" }}>{l.pulled_qty}/{l.quantity}</div>
                      <button disabled={l.pulled_qty >= l.quantity} onClick={() => act("count", l, "", { qty: l.pulled_qty + 1 })} style={{ ...btn("#2563eb"), minWidth: 44, fontSize: 18 }}>+</button>
                    </>}
                    {st === "pending" && <button onClick={() => act("pulled", l)} style={btn("#16a34a")}>{l.quantity > 1 ? `✓ All ${l.quantity}` : "✓ Pulled"}</button>}
                    {st === "pulled" && <button onClick={() => act("pending", l)} style={btn("#2a2a3a")}>Undo</button>}
                    {(st === "pending" || st === "pulled") && <button disabled={busy} onClick={() => missing(l)} style={btn("#b45309")}>Missing</button>}
                    {st === "missing" && <>
                      <button disabled={busy} onClick={() => refund(l)} style={btn("#dc2626")}>Refund</button>
                      <button disabled={busy} onClick={() => act("pending", l, "", { reset: false })} style={btn("#2a2a3a")}>Found it</button>
                    </>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
