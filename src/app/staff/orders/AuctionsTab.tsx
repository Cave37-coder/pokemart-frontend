"use client";
import { useCallback, useEffect, useState } from "react";
import { authFetch, SessionExpiredError } from "@/lib/api";

// Auctions (2026-12-08). Create -> upload photos/video -> Publish. The site then runs itself: closes the auction,
// emails the winner (12h to pay), sends the 11th-hour reminder, and passes it to the next bidder if unpaid.
// Data: /api/orders/admin/auctions/ (+ /<id>/, /<id>/media/, /<id>/action/)

interface Offer { id: number; user: string; email: string; amount: string; status: string; status_display: string; second_chance: boolean; due_at: string; order_id: number | null; method: string }
interface Au {
  id: number; title: string; description: string; state: string; status: string; status_display: string; thumb: string | null;
  current_price: string; start_price: string; bid_step: string; reserve_price: string | null; buy_now_price: string | null; reserve_met: boolean;
  bid_count: number; starts_at: string; ends_at: string; anti_snipe_minutes: number; payment_hours: number;
  high_bidder: string | null; high_bidder_email: string | null; media: { id: number; kind: string; url: string }[]; offers: Offer[];
  bids: { bidder: string; amount: string; kind: string; at: string }[];
}

const card: React.CSSProperties = { background: "#16161f", border: "1px solid #2a2a3a", borderRadius: 10, padding: 12 };
const inp: React.CSSProperties = { background: "#0e0e16", border: "1px solid #2a2a3a", borderRadius: 8, color: "#fff", padding: "9px 10px", fontSize: 13, width: "100%", boxSizing: "border-box" };
const lbl: React.CSSProperties = { color: "#a0a0b0", fontSize: 11, marginBottom: 3, display: "block" };
const btn = (bg: string): React.CSSProperties => ({ background: bg, border: "none", color: "#fff", padding: "8px 12px", borderRadius: 8, fontSize: 12, fontWeight: 700, cursor: "pointer" });
const COLOR: Record<string, string> = { draft: "#555", live: "#16a34a", closed_reserve: "#b45309", awaiting_payment: "#ff6b35", sold: "#2563eb", unsold: "#555", cancelled: "#777" };
const fmt = (s: string) => new Date(s).toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg", dateStyle: "medium", timeStyle: "short" });
// Michael 2026-12-08: every auction ends 20:30 SAST (UTC+2, no DST). Types: Flash 6h, Day 24/36h, Week (ends Thursday).
type Kind = "flash" | "day24" | "day36" | "week";
const KIND_LABEL: Record<Kind, string> = { flash: "⚡ Flash (6 hours)", day24: "☀️ Day (24 hours)", day36: "☀️ Day (36 hours)", week: "📅 Week (ends Thursday)" };
const HOURS: Record<Kind, number> = { flash: 6, day24: 24, day36: 36, week: 168 };
const pad2 = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const nextThursday = () => { const d = new Date(); d.setHours(12, 0, 0, 0); do { d.setDate(d.getDate() + 1); } while (d.getDay() !== 4); return d; };
const iso = (date: string, hhmm: string) => `${date}T${hhmm}:00+02:00`;
const R = (v: string | null) => (v ? `R${Number(v).toFixed(2)}` : "—");

export default function AuctionsTab() {
  const [rows, setRows] = useState<Au[]>([]);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [f, setF] = useState({ title: "", description: "", start_price: "", bid_step: "5", reserve_price: "", buy_now_price: "", product_id: "", starts_at: "", ends_at: "" });
  const [kind, setKind] = useState<Kind>("week");
  const [endDate, setEndDate] = useState(ymd(nextThursday()));
  const [customStart, setCustomStart] = useState(false);
  const [startOverride, setStartOverride] = useState("");
  const endMs = new Date(iso(endDate, "20:30")).getTime();
  const defaultStartMs = endMs - HOURS[kind] * 3600e3;
  const startIso = customStart && startOverride ? new Date(startOverride).toISOString() : new Date(defaultStartMs).toISOString();
  const endDow = new Date(iso(endDate, "20:30")).toLocaleDateString("en-ZA", { weekday: "long", timeZone: "Africa/Johannesburg" });
  const weekendWarn = endDow !== "Thursday";
  const set = (k: string, v: string) => setF((p) => ({ ...p, [k]: v }));

  const load = useCallback(async () => {
    try { const r = await authFetch("/api/orders/admin/auctions/"); const d = await r.json(); setRows(d.results || []); setError(""); }
    catch (e) { setError(e instanceof SessionExpiredError ? "Session expired — please log in again." : "Failed to load auctions."); }
  }, []);
  useEffect(() => { load(); const t = setInterval(load, 20000); return () => clearInterval(t); }, [load]);

  const call = async (path: string, method: string, body?: object | FormData) => {
    setBusy(true); setMsg(""); setError("");
    try {
      const isForm = body instanceof FormData;
      const r = await authFetch(path, { method, headers: isForm || !body ? undefined : { "Content-Type": "application/json" }, body: body ? (isForm ? body : JSON.stringify(body)) : undefined });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setError(j.detail || "Failed."); return null; }
      return j;
    } catch { setError("Request failed."); return null; } finally { setBusy(false); }
  };

  const create = async () => {
    const body = { ...f, starts_at: startIso, ends_at: new Date(endMs).toISOString(), product_id: f.product_id || null, reserve_price: f.reserve_price || null, buy_now_price: f.buy_now_price || null };
    const j = await call("/api/orders/admin/auctions/", "POST", body);
    if (j) { setMsg("Draft created — add photos, then Publish."); setOpen(j.id); setF((p) => ({ ...p, title: "", description: "", start_price: "", reserve_price: "", buy_now_price: "", product_id: "" })); load(); }
  };
  const act = async (id: number, action: string, confirmMsg?: string, extra: object = {}) => {
    if (confirmMsg && !confirm(confirmMsg)) return;
    const j = await call(`/api/orders/admin/auctions/${id}/action/`, "POST", { action, ...extra });
    if (j) { setMsg("Done."); load(); }
  };
  const upload = async (id: number, kind: string, file: File | undefined) => {
    if (!file) return;
    const fd = new FormData(); fd.append("kind", kind); fd.append("file", file);
    const j = await call(`/api/orders/admin/auctions/${id}/media/`, "POST", fd);
    if (j) { setMsg(`${kind} uploaded.`); load(); }
  };
  const rmMedia = async (id: number, mid: number) => { if (await call(`/api/orders/admin/auctions/${id}/media/?media_id=${mid}`, "DELETE")) load(); };

  return (
    <div style={{ color: "#fff" }}>
      <h2 style={{ fontSize: 18, margin: "0 0 4px" }}>🔨 Auctions</h2>
      <p style={{ color: "#a0a0b0", fontSize: 12, marginTop: 0 }}>Create a draft, upload the front/back photos (+ optional video), then Publish. All auctions end 20:30 SAST; winners pay by 18:00 next day; unpaid wins pass to the next bidder automatically.</p>
      {error && <div style={{ color: "#ef4444", fontSize: 13, marginBottom: 8 }}>{error}</div>}
      {msg && <div style={{ color: "#16a34a", fontSize: 13, marginBottom: 8 }}>{msg}</div>}

      <div style={{ ...card, marginBottom: 16 }}>
        <div style={{ fontWeight: 700, marginBottom: 8 }}>New auction</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 10 }}>
          <div style={{ gridColumn: "1 / -1" }}><label style={lbl}>Title (card name, set, grade/condition…)</label><input style={inp} value={f.title} onChange={(e) => set("title", e.target.value)} /></div>
          <div style={{ gridColumn: "1 / -1" }}><label style={lbl}>Description (condition, what&apos;s included, shipping notes)</label><textarea style={{ ...inp, minHeight: 60 }} value={f.description} onChange={(e) => set("description", e.target.value)} /></div>
          <div><label style={lbl}>Start price (R)</label><input style={inp} type="number" value={f.start_price} onChange={(e) => set("start_price", e.target.value)} /></div>
          <div><label style={lbl}>Bid step (R)</label><input style={inp} type="number" value={f.bid_step} onChange={(e) => set("bid_step", e.target.value)} /></div>
          <div><label style={lbl}>Reserve (R, hidden, optional)</label><input style={inp} type="number" value={f.reserve_price} onChange={(e) => set("reserve_price", e.target.value)} /></div>
          <div><label style={lbl}>Buy-it-now (R, optional)</label><input style={inp} type="number" value={f.buy_now_price} onChange={(e) => set("buy_now_price", e.target.value)} /></div>
          <div><label style={lbl}>Auction type</label><select style={inp} value={kind} onChange={(e) => setKind(e.target.value as Kind)}>{(Object.keys(KIND_LABEL) as Kind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</select></div>
          <div><label style={lbl}>Ends on (always 20:30)</label><input style={inp} type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} /></div>
          <div style={{ gridColumn: "1 / -1", fontSize: 12, color: "#a0a0b0" }}>
            Starts <b style={{ color: "#fff" }}>{fmt(startIso)}</b> · ends <b style={{ color: "#fff" }}>{fmt(new Date(endMs).toISOString())}</b> · winner pays by 18:00 next day.{" "}
            <a style={{ color: "#ff6b35", cursor: "pointer" }} onClick={() => setCustomStart(!customStart)}>{customStart ? "use automatic start" : "change start time"}</a>
            {customStart && <input style={{ ...inp, marginTop: 6, maxWidth: 240 }} type="datetime-local" value={startOverride} onChange={(e) => setStartOverride(e.target.value)} />}
            {weekendWarn && <div style={{ color: "#f59e0b", marginTop: 4 }}>⚠ This ends on a {endDow}. Thursday is best (payday is Friday). Fine if intended.</div>}
            {kind === "week" && endDow !== "Thursday" && <div style={{ color: "#f59e0b" }}>Week auctions normally end Thursday.</div>}
          </div>
          <div><label style={lbl}>Site product ID (optional, holds 1 stock)</label><input style={inp} type="number" value={f.product_id} onChange={(e) => set("product_id", e.target.value)} /></div>
        </div>
        <button disabled={busy || !f.title || !f.start_price} onClick={create} style={{ ...btn("#ff6b35"), marginTop: 10, opacity: busy || !f.title || !f.start_price ? 0.5 : 1 }}>Create draft</button>
      </div>

      {rows.length === 0 && <p style={{ color: "#a0a0b0" }}>No auctions yet.</p>}
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {rows.map((a) => {
          const isOpen = open === a.id; const offer = a.offers.find((o) => o.status === "offered");
          return (
            <div key={a.id} style={card}>
              <div style={{ display: "flex", gap: 12, alignItems: "center", cursor: "pointer" }} onClick={() => setOpen(isOpen ? null : a.id)}>
                <div style={{ width: 48, height: 64, background: "#0e0e16", borderRadius: 6, overflow: "hidden", flexShrink: 0 }}>{a.thumb && <img src={a.thumb} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />}</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>#{a.id} {a.title}</div>
                  <div style={{ fontSize: 12, color: "#a0a0b0" }}>{R(a.bid_count ? a.current_price : a.start_price)} · {a.bid_count} bids · ends {fmt(a.ends_at)}{a.reserve_price && <> · reserve {R(a.reserve_price)} {a.reserve_met ? "✓ met" : "✗ not met"}</>}</div>
                </div>
                <span style={{ background: COLOR[a.status] || "#555", fontSize: 11, fontWeight: 700, padding: "3px 8px", borderRadius: 20 }}>{a.status_display}</span>
              </div>
              {isOpen && (
                <div style={{ marginTop: 12, borderTop: "1px solid #2a2a3a", paddingTop: 12 }}>
                  <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
                    {a.media.map((m) => (
                      <div key={m.id} style={{ width: 90, fontSize: 10, color: "#a0a0b0", textAlign: "center" }}>
                        {m.kind === "video" ? <video src={m.url} style={{ width: 90, height: 120, background: "#000" }} /> : <img src={m.url} alt={m.kind} style={{ width: 90, height: 120, objectFit: "cover", borderRadius: 4 }} />}
                        {m.kind} {a.status === "draft" && <a onClick={() => rmMedia(a.id, m.id)} style={{ color: "#ef4444", cursor: "pointer" }}>✕</a>}
                      </div>))}
                  </div>
                  {(a.status === "draft" || a.status === "live") && (
                    <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
                      {([["front", "Front photo"], ["back", "Back photo"], ["photo", "Extra photo"], ["video", "Video (≤40MB)"]] as const).map(([k, l]) => (
                        <label key={k} style={{ ...btn("#2a2a3a"), display: "inline-block" }}>{l}<input type="file" hidden accept={k === "video" ? "video/*" : "image/*"} onChange={(e) => { upload(a.id, k, e.target.files?.[0]); e.target.value = ""; }} /></label>))}
                    </div>)}
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
                    {a.status === "draft" && <button disabled={busy} style={btn("#16a34a")} onClick={() => act(a.id, "publish", "Publish this auction now?")}>Publish</button>}
                    {a.status === "draft" && <button disabled={busy} style={btn("#7f1d1d")} onClick={async () => { if (confirm("Delete this draft?") && await call(`/api/orders/admin/auctions/${a.id}/`, "DELETE")) load(); }}>Delete draft</button>}
                    {a.status === "live" && <button disabled={busy} style={btn("#b45309")} onClick={() => act(a.id, "end_now", "End the auction now?")}>End now</button>}
                    {(a.status === "live" || a.status === "closed_reserve") && <button disabled={busy} style={btn("#7f1d1d")} onClick={() => act(a.id, "cancel", "Cancel this auction?")}>Cancel</button>}
                    {a.status === "closed_reserve" && <button disabled={busy} style={btn("#16a34a")} onClick={() => act(a.id, "accept_reserve", `Sell to ${a.high_bidder} at ${R(a.current_price)} (below reserve)?`)}>Accept {R(a.current_price)} anyway</button>}
                    {offer && <>
                      <button disabled={busy} style={btn("#2563eb")} onClick={() => act(a.id, "extend_payment", "Give the winner 24 more hours?", { hours: 24 })}>+24h to pay</button>
                      <button disabled={busy} style={btn("#16a34a")} onClick={() => act(a.id, "mark_paid", "Mark as paid (confirms the EFT)?")}>Mark paid (EFT)</button>
                      <button disabled={busy} style={btn("#b45309")} onClick={() => act(a.id, "skip_to_next", "Winner didn't pay: offer to the next bidder now?")}>Skip to next bidder</button></>}
                  </div>
                  {a.offers.length > 0 && <div style={{ fontSize: 12, marginBottom: 10 }}>
                    <b>Payment chain</b>
                    {a.offers.map((o) => <div key={o.id} style={{ color: "#c0c0d0", padding: "2px 0" }}>{o.second_chance ? "2nd chance → " : "Winner → "}{o.user} ({o.email}) {R(o.amount)} · <b>{o.status_display}</b>{o.status === "offered" && <> · due {fmt(o.due_at)}</>}{o.order_id && <> · order #{o.order_id} ({o.method})</>}</div>)}
                  </div>}
                  <div style={{ fontSize: 12, color: "#a0a0b0" }}>
                    <b style={{ color: "#fff" }}>Bids</b> {a.high_bidder && <>(leading: {a.high_bidder} {a.high_bidder_email})</>}
                    {a.bids.map((b, i) => <div key={i}>{b.bidder} — {R(b.amount)} {b.kind !== "bid" && `(${b.kind})`} · {fmt(b.at)}</div>)}
                    {a.bids.length === 0 && <div>No bids yet.</div>}
                  </div>
                </div>)}
            </div>);
        })}
      </div>
    </div>
  );
}
