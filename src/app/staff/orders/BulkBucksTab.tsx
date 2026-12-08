"use client";
import { useEffect, useState } from "react";
import { authFetch, SessionExpiredError } from "@/lib/api";

// Bulk Bucks (2026-12-08): staff settings + customer lookup/adjust. Earned when an order reaches
// "Deposited at Pudo Locker" or "Complete"; reversed if the order is cancelled afterwards.
interface Settings {
  enabled: boolean; rand_per_buck: string; redeem_bucks: number; redeem_credit: string; expiry_months: number;
  exclude_sale_items: boolean; exclude_credit_portion: boolean; exclude_no_credit_cards: boolean;
}
interface Row { id: number; date: string; kind_display: string; points: number; note: string }
interface Cust { id: number; name: string; username: string; email: string; balance: number; history: Row[] }

const card: React.CSSProperties = { background: "#16161f", border: "1px solid #2a2a3a", borderRadius: 10, padding: 12, marginBottom: 14 };
const inp: React.CSSProperties = { background: "#0e0e16", border: "1px solid #2a2a3a", borderRadius: 8, color: "#fff", padding: "9px 10px", fontSize: 13, width: "100%", boxSizing: "border-box" };
const lbl: React.CSSProperties = { color: "#a0a0b0", fontSize: 11, marginBottom: 3, display: "block" };
const btn = (bg: string): React.CSSProperties => ({ background: bg, border: "none", color: "#fff", padding: "9px 14px", borderRadius: 8, fontSize: 13, fontWeight: 700, cursor: "pointer" });

export default function BulkBucksTab() {
  const [s, setS] = useState<Settings | null>(null);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [custs, setCusts] = useState<Cust[]>([]);
  const [adj, setAdj] = useState<Record<number, { pts: string; note: string }>>({});

  const fail = (e: unknown, fb: string) => setErr(e instanceof SessionExpiredError ? "Session expired — please log in again." : fb);
  useEffect(() => { authFetch("/api/orders/admin/loyalty/settings/").then((r) => r.json()).then(setS).catch((e) => fail(e, "Failed to load settings.")); }, []);

  const save = async () => {
    if (!s) return;
    setErr(""); setMsg("");
    try {
      const res = await authFetch("/api/orders/admin/loyalty/settings/", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(s) });
      const d = await res.json();
      if (!res.ok) setErr(d.error || "Could not save."); else { setS(d); setMsg("Saved."); }
    } catch (e) { fail(e, "Could not save."); }
  };
  const search = async () => {
    setErr("");
    try { const res = await authFetch(`/api/orders/admin/loyalty/lookup/?q=${encodeURIComponent(q.trim())}`); const d = await res.json(); setCusts(d.users || []); }
    catch (e) { fail(e, "Search failed."); }
  };
  const adjust = async (c: Cust) => {
    const a = adj[c.id]; if (!a || !a.pts) return;
    setErr(""); setMsg("");
    try {
      const res = await authFetch("/api/orders/admin/loyalty/adjust/", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ user_id: c.id, points: a.pts, note: a.note }) });
      const d = await res.json();
      if (!res.ok) setErr(d.error || "Could not adjust."); else { setMsg(`${c.name}: balance now ${d.balance} Bucks.`); setAdj((p) => ({ ...p, [c.id]: { pts: "", note: "" } })); search(); }
    } catch (e) { fail(e, "Could not adjust."); }
  };
  const set = (k: keyof Settings, v: string | boolean | number) => setS((p) => (p ? { ...p, [k]: v } : p));

  return (
    <div>
      {s && (
        <div style={card}>
          <div style={{ color: "#fff", fontWeight: 700, marginBottom: 4 }}>⭐ Bulk Bucks settings</div>
          <div style={{ color: "#a0a0b0", fontSize: 12, marginBottom: 10 }}>Changes apply to future earning and redeeming. Bucks already earned keep their original expiry date.</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))", gap: 10 }}>
            <div><span style={lbl}>Spend (R) per 1 Buck</span><input value={s.rand_per_buck} onChange={(e) => set("rand_per_buck", e.target.value)} style={inp} inputMode="decimal" /></div>
            <div><span style={lbl}>Bucks per redeem step</span><input value={s.redeem_bucks} onChange={(e) => set("redeem_bucks", e.target.value)} style={inp} inputMode="numeric" /></div>
            <div><span style={lbl}>Store credit per step (R)</span><input value={s.redeem_credit} onChange={(e) => set("redeem_credit", e.target.value)} style={inp} inputMode="decimal" /></div>
            <div><span style={lbl}>Expiry (months, 0 = never)</span><input value={s.expiry_months} onChange={(e) => set("expiry_months", e.target.value)} style={inp} inputMode="numeric" /></div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 12, color: "#fff", fontSize: 13 }}>
            <label><input type="checkbox" checked={s.enabled} onChange={(e) => set("enabled", e.target.checked)} /> Bulk Bucks switched on</label>
            <div style={{ color: "#a0a0b0", fontSize: 12, marginTop: 4 }}>Exclusions (all off for now — everything earns):</div>
            <label><input type="checkbox" checked={s.exclude_sale_items} onChange={(e) => set("exclude_sale_items", e.target.checked)} /> Items bought on sale earn nothing</label>
            <label><input type="checkbox" checked={s.exclude_credit_portion} onChange={(e) => set("exclude_credit_portion", e.target.checked)} /> Part paid with store credit earns nothing</label>
            <label><input type="checkbox" checked={s.exclude_no_credit_cards} onChange={(e) => set("exclude_no_credit_cards", e.target.checked)} /> High-value (no-store-credit) cards earn nothing</label>
          </div>
          <button onClick={save} style={{ ...btn("#ff6b35"), marginTop: 12 }}>Save settings</button>
        </div>
      )}
      {err && <div style={{ color: "#ff6b6b", marginBottom: 8 }}>{err}</div>}
      {msg && <div style={{ color: "#4ade80", marginBottom: 8, fontWeight: 700 }}>{msg}</div>}

      <div style={card}>
        <div style={{ color: "#fff", fontWeight: 700, marginBottom: 8 }}>Customer lookup &amp; adjust</div>
        <div style={{ display: "flex", gap: 8 }}>
          <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && search()} placeholder="Name, username or email" style={inp} />
          <button onClick={search} style={btn("#2563eb")}>Search</button>
        </div>
        {custs.map((c) => (
          <div key={c.id} style={{ borderTop: "1px solid #2a2a3a", marginTop: 12, paddingTop: 10, color: "#fff" }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
              <b>{c.name} <span style={{ color: "#777", fontWeight: 400 }}>{c.username} · {c.email}</span></b>
              <b style={{ color: "#fbbf24" }}>{c.balance} Bucks</b>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
              <input placeholder="+/- Bucks" value={adj[c.id]?.pts || ""} onChange={(e) => setAdj((p) => ({ ...p, [c.id]: { pts: e.target.value, note: p[c.id]?.note || "" } }))} style={{ ...inp, width: 110 }} inputMode="numeric" />
              <input placeholder="Reason (e.g. Trade Day bonus)" value={adj[c.id]?.note || ""} onChange={(e) => setAdj((p) => ({ ...p, [c.id]: { pts: p[c.id]?.pts || "", note: e.target.value } }))} style={{ ...inp, flex: 1, minWidth: 160 }} />
              <button onClick={() => adjust(c)} style={btn("#16a34a")}>Apply</button>
            </div>
            {c.history.length > 0 && (
              <div style={{ marginTop: 8, display: "grid", gap: 3 }}>
                {c.history.map((r) => (
                  <div key={r.id} style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "#a0a0b0" }}>
                    <span>{new Date(r.date).toLocaleDateString("en-ZA", { day: "2-digit", month: "short" })} · {r.kind_display}{r.note ? ` · ${r.note}` : ""}</span>
                    <span style={{ color: r.points >= 0 ? "#fbbf24" : "#ff6b6b", fontWeight: 700 }}>{r.points >= 0 ? "+" : ""}{r.points}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
