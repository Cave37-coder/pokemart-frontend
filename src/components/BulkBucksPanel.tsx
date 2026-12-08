"use client";
// Bulk Bucks (2026-12-08): the loyalty points balance on the customer's profile. Earned on handed-over orders,
// redeemed in steps as store credit. Data: /api/loyalty/ and /api/loyalty/redeem/.
import { useCallback, useEffect, useState } from "react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "https://pokemart-api-production.up.railway.app";

interface Row { id: number; date: string; kind: string; kind_display: string; points: number; note: string; order_id: number | null }
interface Data {
  enabled: boolean; balance: number; redeemable_bucks: number; redeemable_value: string; redeem_bucks: number; redeem_credit: string;
  rand_per_buck: string; expiry_months: number; next_expiry: string | null; next_expiry_bucks: number; history: Row[];
}

export default function BulkBucksPanel({ sectionStyle }: { sectionStyle: React.CSSProperties }) {
  const [d, setD] = useState<Data | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const load = useCallback(() => {
    const token = localStorage.getItem("access_token");
    if (!token) return;
    fetch(`${API_URL}/api/loyalty/`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.json() : null)).then((x) => x && setD(x)).catch(() => {});
  }, []);
  useEffect(() => { load(); }, [load]);

  if (!d || !d.enabled) return null;

  const redeem = async () => {
    const token = localStorage.getItem("access_token");
    if (!token || busy) return;
    if (!window.confirm(`Turn ${d.redeemable_bucks} Bulk Bucks into R${parseFloat(d.redeemable_value).toFixed(2)} store credit?`)) return;
    setBusy(true); setErr(""); setMsg("");
    try {
      const res = await fetch(`${API_URL}/api/loyalty/redeem/`, {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ points: d.redeemable_bucks }),
      });
      const x = await res.json();
      if (!res.ok) setErr(x.error || "Could not redeem.");
      else { setD(x); setMsg(`R${parseFloat(x.redeemed_value).toFixed(2)} added to your store credit!`); window.dispatchEvent(new Event("credit-updated")); }
    } catch { setErr("Could not redeem — check your connection."); }
    setBusy(false);
  };

  const toNext = d.redeem_bucks - (d.balance % d.redeem_bucks);
  return (
    <div style={sectionStyle}>
      <p style={{ color: "#a0a0b0", fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", margin: "0 0 12px 0" }}>
        ⭐ Bulk Bucks
      </p>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div style={{ fontSize: 28, fontWeight: 800, color: "#fbbf24" }}>{d.balance.toLocaleString()} <span style={{ fontSize: 14, color: "#a0a0b0", fontWeight: 600 }}>Bucks</span></div>
        <div style={{ fontSize: 12, color: "#a0a0b0" }}>
          Earn 1 Buck for every R{parseFloat(d.rand_per_buck).toFixed(0)} you spend. {d.redeem_bucks} Bucks = R{parseFloat(d.redeem_credit).toFixed(0)} store credit.
        </div>
      </div>
      {d.redeemable_bucks > 0 ? (
        <button disabled={busy} onClick={redeem}
          style={{ marginTop: 12, background: "#fbbf24", color: "#1a1a2e", border: "none", borderRadius: 8, padding: "10px 16px", fontSize: 13, fontWeight: 800, cursor: "pointer" }}>
          Redeem {d.redeemable_bucks} Bucks → R{parseFloat(d.redeemable_value).toFixed(2)} credit
        </button>
      ) : (
        <div style={{ marginTop: 10, fontSize: 12, color: "#a0a0b0" }}>{toNext} more Bucks until your next R{parseFloat(d.redeem_credit).toFixed(0)} credit.</div>
      )}
      {msg && <div style={{ marginTop: 8, color: "#10B981", fontWeight: 700, fontSize: 13 }}>{msg}</div>}
      {err && <div style={{ marginTop: 8, color: "#EF4444", fontSize: 13 }}>{err}</div>}
      {d.next_expiry && d.expiry_months > 0 && (
        <div style={{ marginTop: 8, fontSize: 11, color: "#777" }}>
          {d.next_expiry_bucks} Bucks expire on {new Date(d.next_expiry).toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric" })}. Bucks are earned once your order is handed over.
        </div>
      )}
      {d.history.length > 0 && (
        <>
          <button onClick={() => setOpen((o) => !o)}
            style={{ marginTop: 12, background: "none", border: "1px solid #2a2a3a", color: "#a0a0b0", borderRadius: 6, padding: "5px 10px", fontSize: 12, cursor: "pointer" }}>
            {open ? "Hide history" : `Show history (${d.history.length})`}
          </button>
          {open && (
            <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 6 }}>
              {d.history.map((r) => (
                <div key={r.id} style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 12, borderBottom: "1px solid #2a2a3a", paddingBottom: 6 }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ color: "#ddd" }}>{r.kind_display}{r.note && <span style={{ color: "#888" }}> · {r.note}</span>}</div>
                    <div style={{ color: "#555", fontSize: 11 }}>{new Date(r.date).toLocaleDateString("en-ZA", { day: "2-digit", month: "short", year: "numeric" })}</div>
                  </div>
                  <div style={{ color: r.points >= 0 ? "#fbbf24" : "#EF4444", fontWeight: 700, flexShrink: 0 }}>{r.points >= 0 ? "+" : ""}{r.points}</div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
