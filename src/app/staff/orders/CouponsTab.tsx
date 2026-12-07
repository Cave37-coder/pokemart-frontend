"use client";
import { useCallback, useEffect, useState } from "react";
import { authFetch, SessionExpiredError } from "@/lib/api";

// Coupons (2026-12-07): % off / R off / single-use prize codes. Best single discount wins at checkout (never
// stacked with the 5% community discount). Data: /api/orders/admin/coupons/ (+ /<id>/ toggle|delete).

interface Coupon {
  id: number; code: string; description: string; kind: "percent" | "amount"; value: string; min_spend: string;
  max_uses: number | null; per_customer: number; uses_count: number; active: boolean; customer: string;
  expires_at: string | null; created_at: string;
}
const card: React.CSSProperties = { background: "#16161f", border: "1px solid #2a2a3a", borderRadius: 10, padding: 12 };
const inp: React.CSSProperties = { background: "#0e0e16", border: "1px solid #2a2a3a", borderRadius: 8, color: "#fff", padding: "9px 10px", fontSize: 13, width: "100%", boxSizing: "border-box" };
const lbl: React.CSSProperties = { color: "#a0a0b0", fontSize: 11, marginBottom: 3, display: "block" };
const btn = (bg: string): React.CSSProperties => ({ background: bg, border: "none", color: "#fff", padding: "9px 14px", borderRadius: 8, fontSize: 13, fontWeight: 700, cursor: "pointer" });

export default function CouponsTab() {
  const [rows, setRows] = useState<Coupon[]>([]);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ code: "", description: "", kind: "percent", value: "10", min_spend: "", max_uses: "", per_customer: "1", expires_at: "", customer: "", count: "1", send_email: false, note: "", email_to: "", email_name: "" });
  const set = (k: string, v: string | boolean) => setF((p) => ({ ...p, [k]: v }));

  const load = useCallback(async () => {
    try {
      const res = await authFetch("/api/orders/admin/coupons/");
      const d = await res.json(); setRows(d.results || []); setError("");
    } catch (e) { setError(e instanceof SessionExpiredError ? "Session expired — please log in again." : "Failed to load coupons."); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const create = async () => {
    setBusy(true); setMsg(""); setError("");
    try {
      const res = await authFetch("/api/orders/admin/coupons/", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(f),
      });
      const d = await res.json();
      if (!res.ok) { setError(d.error || "Could not create the coupon."); }
      else {
        const codes = (d.results as Coupon[]).map((c) => c.code);
        setMsg((codes.length === 1 ? `Created ${codes[0]}` : `Created ${codes.length} codes:\n${codes.join("\n")}`) + (d.email ? `\n${d.email}` : ""));
        set("code", ""); await load();
      }
    } catch { setError("Could not create the coupon — check your connection."); }
    setBusy(false);
  };

  const act = async (c: Coupon, action: "toggle" | "delete") => {
    if (action === "delete" && !window.confirm(`Delete ${c.code}?`)) return;
    try {
      const res = await authFetch(`/api/orders/admin/coupons/${c.id}/`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }),
      });
      const d = await res.json();
      if (!res.ok) setError(d.error || "Failed."); else load();
    } catch { setError("Failed — check your connection."); }
  };

  const emailIt = async (c: Coupon) => {
    let email_to = "", email_name = "";
    if (!c.customer) {
      email_to = window.prompt(`Send ${c.code} to which email address?`) || "";
      if (!email_to.trim()) return;
      email_name = window.prompt("Customer's first name (for 'Hey ___!')", "") || "";
    }
    const note = window.prompt("Personal note to include (optional — leave blank for none):", "");
    if (note === null) return;
    try {
      const res = await authFetch(`/api/orders/admin/coupons/${c.id}/`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "email", email_to, email_name, note }),
      });
      const d = await res.json();
      if (!res.ok) { setError(d.error || "Email failed."); setMsg(""); } else { setError(""); setMsg(d.email || "Email sent."); }
    } catch { setError("Email failed — check your connection."); }
  };

  const fmt = (c: Coupon) => (c.kind === "percent" ? `${Number(c.value)}% off` : `R${Number(c.value).toFixed(2)} off`);

  return (
    <div>
      <div style={{ ...card, marginBottom: 14 }}>
        <div style={{ color: "#fff", fontWeight: 700, marginBottom: 8 }}>New coupon</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 10 }}>
          <div><span style={lbl}>Type</span>
            <select value={f.kind} onChange={(e) => set("kind", e.target.value)} style={inp}>
              <option value="percent">% off the order</option><option value="amount">R amount off</option>
            </select></div>
          <div><span style={lbl}>{f.kind === "percent" ? "Percent" : "Rand"}</span><input value={f.value} onChange={(e) => set("value", e.target.value)} style={inp} inputMode="decimal" /></div>
          <div><span style={lbl}>Code (blank = random)</span><input value={f.code} onChange={(e) => set("code", e.target.value)} placeholder="e.g. THANKS10" style={{ ...inp, textTransform: "uppercase" }} /></div>
          <div><span style={lbl}>How many codes (random)</span><input value={f.count} onChange={(e) => set("count", e.target.value)} style={inp} inputMode="numeric" /></div>
          <div><span style={lbl}>Min card spend (R)</span><input value={f.min_spend} onChange={(e) => set("min_spend", e.target.value)} style={inp} inputMode="decimal" /></div>
          <div><span style={lbl}>Total uses (blank = unlimited; batches default 1)</span><input value={f.max_uses} onChange={(e) => set("max_uses", e.target.value)} style={inp} inputMode="numeric" /></div>
          <div><span style={lbl}>Uses per customer</span><input value={f.per_customer} onChange={(e) => set("per_customer", e.target.value)} style={inp} inputMode="numeric" /></div>
          <div><span style={lbl}>Expires (date)</span><input type="date" value={f.expires_at} onChange={(e) => set("expires_at", e.target.value)} style={inp} /></div>
          <div><span style={lbl}>Only for customer (username/email)</span><input value={f.customer} onChange={(e) => set("customer", e.target.value)} style={inp} /></div>
          <div style={{ gridColumn: "1 / -1" }}><span style={lbl}>Note (internal — prize, thank-you…)</span><input value={f.description} onChange={(e) => set("description", e.target.value)} style={inp} /></div>
        </div>
        <label style={{ color: "#fff", fontSize: 13, display: "flex", alignItems: "center", gap: 8, marginTop: 12 }}>
          <input type="checkbox" checked={f.send_email} onChange={(e) => set("send_email", e.target.checked)} />
          📧 Email this coupon to the customer (single coupon only)
        </label>
        {f.send_email && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 10, marginTop: 8 }}>
            {!f.customer && <>
              <div><span style={lbl}>Email address (or pick a customer above)</span><input value={f.email_to} onChange={(e) => set("email_to", e.target.value)} style={inp} /></div>
              <div><span style={lbl}>Their first name</span><input value={f.email_name} onChange={(e) => set("email_name", e.target.value)} style={inp} /></div>
            </>}
            <div style={{ gridColumn: "1 / -1" }}><span style={lbl}>Personal note (shown in the email, optional)</span>
              <textarea value={f.note} onChange={(e) => set("note", e.target.value)} rows={3} placeholder="e.g. Thanks for being such a great customer — enjoy!" style={{ ...inp, resize: "vertical" }} /></div>
          </div>
        )}
        <button disabled={busy} onClick={create} style={{ ...btn("#ff6b35"), marginTop: 10 }}>{busy ? "Creating…" : "Create"}</button>
        {error && <div style={{ color: "#ff6b6b", marginTop: 8 }}>{error}</div>}
        {msg && <pre style={{ color: "#4ade80", marginTop: 8, whiteSpace: "pre-wrap", fontSize: 14, fontWeight: 700 }}>{msg}</pre>}
      </div>

      <div style={{ display: "grid", gap: 8 }}>
        {rows.length === 0 && <div style={{ color: "#a0a0b0" }}>No coupons yet.</div>}
        {rows.map((c) => (
          <div key={c.id} style={{ ...card, opacity: c.active ? 1 : 0.55, display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ color: "#fff", minWidth: 200 }}>
              <div style={{ fontWeight: 800, letterSpacing: 1 }}>{c.code} <span style={{ color: "#ff6b35", fontWeight: 700 }}>· {fmt(c)}</span></div>
              <div style={{ color: "#a0a0b0", fontSize: 12 }}>
                Used {c.uses_count}{c.max_uses !== null ? `/${c.max_uses}` : ""}
                {Number(c.min_spend) > 0 && ` · min R${Number(c.min_spend).toFixed(0)}`}
                {c.customer && ` · for ${c.customer}`}
                {c.expires_at && ` · expires ${c.expires_at.slice(0, 10)}`}
                {c.description && ` · ${c.description}`}
              </div>
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              <button onClick={() => navigator.clipboard?.writeText(c.code)} style={btn("#2a2a3a")}>Copy</button>
              <button onClick={() => emailIt(c)} style={btn("#2563eb")}>📧 Email</button>
              <button onClick={() => act(c, "toggle")} style={btn(c.active ? "#b45309" : "#16a34a")}>{c.active ? "Deactivate" : "Activate"}</button>
              {c.uses_count === 0 && <button onClick={() => act(c, "delete")} style={btn("#dc2626")}>Delete</button>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
