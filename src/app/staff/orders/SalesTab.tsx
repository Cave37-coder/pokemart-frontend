"use client";
import { useCallback, useEffect, useState } from "react";
import { authFetch, SessionExpiredError } from "@/lib/api";

// Sale events (2026-12-07): % off the whole site, chosen sets, or chosen cards/products, between two dates.
// Sale prices are live calculations -- regular prices are never changed. Community discount and coupons do NOT
// apply to items on sale (best single discount wins). Data: /api/orders/admin/sales/ (+ /<id>/).

interface Sale {
  id: number; name: string; percent: string; scope: "site" | "sets" | "cards"; banner: string; active: boolean;
  state: "live" | "scheduled" | "ended" | "off"; starts_at: string; ends_at: string; include_sealed: boolean; include_accessories: boolean;
  sets: { id: number; code: string; name: string }[]; products: { id: number; name: string; set_code: string; card_number: string; variant: string }[]; product_count: number;
}
interface SetOpt { id: number; code: string; name: string; era?: { name?: string } | null }
interface Hit { id: number; name: string; set_code: string; card_number: string; variant: string; price: number; image_url: string }
type Kind = "cards" | "sealed" | "accessories";

const card: React.CSSProperties = { background: "#16161f", border: "1px solid #2a2a3a", borderRadius: 10, padding: 12 };
const inp: React.CSSProperties = { background: "#0e0e16", border: "1px solid #2a2a3a", borderRadius: 8, color: "#fff", padding: "9px 10px", fontSize: 13, width: "100%", boxSizing: "border-box" };
const lbl: React.CSSProperties = { color: "#a0a0b0", fontSize: 11, marginBottom: 3, display: "block" };
const btn = (bg: string): React.CSSProperties => ({ background: bg, border: "none", color: "#fff", padding: "9px 14px", borderRadius: 8, fontSize: 13, fontWeight: 700, cursor: "pointer" });
const STATE_COLOR: Record<string, string> = { live: "#16a34a", scheduled: "#2563eb", ended: "#555", off: "#b45309" };

// "2026-12-12T09:00" for <input type=datetime-local>
const local = (d: Date) => { const p = (n: number) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };

export default function SalesTab() {
  const [rows, setRows] = useState<Sale[]>([]);
  const [sets, setSets] = useState<SetOpt[]>([]);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const now = new Date(); const week = new Date(now.getTime() + 7 * 864e5);
  const [f, setF] = useState({ name: "", percent: "10", scope: "site" as "site" | "sets" | "cards", banner: "", starts_at: local(now), ends_at: local(week), include_sealed: true, include_accessories: true });
  const [pickSets, setPickSets] = useState<number[]>([]);
  const [setFilter, setSetFilter] = useState("");
  const [picked, setPicked] = useState<Hit[]>([]);
  const [kind, setKind] = useState<Kind>("cards");
  const [term, setTerm] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const set = (k: string, v: string | boolean) => setF((p) => ({ ...p, [k]: v }));

  const load = useCallback(async () => {
    try { const res = await authFetch("/api/orders/admin/sales/"); const d = await res.json(); setRows(d.results || []); setError(""); }
    catch (e) { setError(e instanceof SessionExpiredError ? "Session expired — please log in again." : "Failed to load sales."); }
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { authFetch("/api/sets/").then((r) => r.json()).then((d) => setSets(d.results || d || [])).catch(() => {}); }, []);

  useEffect(() => {
    if (f.scope !== "cards" || term.trim().length < 2) { setHits([]); return; }
    const t = setTimeout(async () => {
      try {
        const res = await authFetch(`/api/orders/admin/card-search/?kind=${kind}&term=${encodeURIComponent(term.trim())}`);
        const d = await res.json(); setHits((d.results || []).slice(0, 30));
      } catch { setHits([]); }
    }, 350);
    return () => clearTimeout(t);
  }, [term, kind, f.scope]);

  const create = async () => {
    setBusy(true); setError(""); setMsg("");
    try {
      const res = await authFetch("/api/orders/admin/sales/", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...f, set_ids: pickSets, product_ids: picked.map((p) => p.id) }),
      });
      const d = await res.json();
      if (!res.ok) setError(d.error || "Could not create the sale.");
      else { setMsg(`Created "${d.name}" — ${d.state === "live" ? "it is live now." : "scheduled."}`); setPicked([]); setPickSets([]); load(); }
    } catch { setError("Could not create the sale — check your connection."); }
    setBusy(false);
  };
  const act = async (s: Sale, action: "toggle" | "end_now" | "delete") => {
    if (action === "delete" && !window.confirm(`Delete "${s.name}"?`)) return;
    if (action === "end_now" && !window.confirm(`End "${s.name}" right now?`)) return;
    try {
      const res = await authFetch(`/api/orders/admin/sales/${s.id}/`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) });
      const d = await res.json(); if (!res.ok) setError(d.error || "Failed."); else load();
    } catch { setError("Failed — check your connection."); }
  };
  const fmtDT = (iso: string) => new Date(iso).toLocaleString("en-ZA", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Johannesburg" });
  const shownSets = sets.filter((s) => !setFilter || `${s.name} ${s.code}`.toLowerCase().includes(setFilter.toLowerCase())).slice(0, 80);

  return (
    <div>
      <div style={{ ...card, marginBottom: 14 }}>
        <div style={{ color: "#fff", fontWeight: 700, marginBottom: 4 }}>New sale event</div>
        <div style={{ color: "#a0a0b0", fontSize: 12, marginBottom: 10 }}>Regular prices stay as they are — the sale price shows (struck-through original) and is charged only while the sale runs. Items on sale don&apos;t get the community discount or coupons.</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))", gap: 10 }}>
          <div><span style={lbl}>Sale name</span><input value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. Summer Sale" style={inp} /></div>
          <div><span style={lbl}>Percent off</span><input value={f.percent} onChange={(e) => set("percent", e.target.value)} style={inp} inputMode="decimal" /></div>
          <div><span style={lbl}>Starts</span><input type="datetime-local" value={f.starts_at} onChange={(e) => set("starts_at", e.target.value)} style={inp} /></div>
          <div><span style={lbl}>Ends</span><input type="datetime-local" value={f.ends_at} onChange={(e) => set("ends_at", e.target.value)} style={inp} /></div>
          <div style={{ gridColumn: "1 / -1" }}><span style={lbl}>Banner line (optional — shown at the top of the site)</span><input value={f.banner} onChange={(e) => set("banner", e.target.value)} placeholder="e.g. 10% off everything this weekend!" style={inp} /></div>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "12px 0 8px" }}>
          {([["site", "🌍 Whole site"], ["sets", "📦 Chosen sets"], ["cards", "🃏 Chosen cards / products"]] as const).map(([k, l]) => (
            <button key={k} onClick={() => set("scope", k)} style={{ ...btn(f.scope === k ? "#ff6b35" : "#2a2a3a") }}>{l}</button>
          ))}
        </div>
        {f.scope !== "cards" && (
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap", color: "#fff", fontSize: 13, marginBottom: 8 }}>
            <label><input type="checkbox" checked={f.include_sealed} onChange={(e) => set("include_sealed", e.target.checked)} /> Include sealed products</label>
            <label><input type="checkbox" checked={f.include_accessories} onChange={(e) => set("include_accessories", e.target.checked)} /> Include accessories</label>
            {f.scope === "sets" && <span style={{ color: "#a0a0b0" }}>(sealed &amp; accessories have no set, so they only join a whole-site sale)</span>}
          </div>
        )}
        {f.scope === "sets" && (
          <div>
            <input value={setFilter} onChange={(e) => setSetFilter(e.target.value)} placeholder="Filter sets…" style={{ ...inp, marginBottom: 6 }} />
            <div style={{ maxHeight: 220, overflowY: "auto", border: "1px solid #2a2a3a", borderRadius: 8, padding: 6 }}>
              {shownSets.map((s) => (
                <label key={s.id} style={{ display: "block", color: "#fff", fontSize: 13, padding: "3px 4px" }}>
                  <input type="checkbox" checked={pickSets.includes(s.id)} onChange={(e) => setPickSets((p) => e.target.checked ? [...p, s.id] : p.filter((x) => x !== s.id))} /> {s.name} <span style={{ color: "#777" }}>({s.code}{s.era?.name ? ` · ${s.era.name}` : ""})</span>
                </label>
              ))}
            </div>
            <div style={{ color: "#a0a0b0", fontSize: 12, marginTop: 4 }}>{pickSets.length} set(s) chosen</div>
          </div>
        )}
        {f.scope === "cards" && (
          <div>
            <div style={{ display: "flex", gap: 6, marginBottom: 6, flexWrap: "wrap" }}>
              {(["cards", "sealed", "accessories"] as Kind[]).map((k) => <button key={k} onClick={() => setKind(k)} style={btn(kind === k ? "#2563eb" : "#2a2a3a")}>{k[0].toUpperCase() + k.slice(1)}</button>)}
            </div>
            <input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Search name… (2+ letters)" style={inp} />
            {hits.length > 0 && (
              <div style={{ maxHeight: 240, overflowY: "auto", border: "1px solid #2a2a3a", borderRadius: 8, marginTop: 6 }}>
                {hits.map((h) => (
                  <button key={h.id} onClick={() => !picked.some((p) => p.id === h.id) && setPicked((p) => [...p, h])}
                    style={{ display: "flex", gap: 8, alignItems: "center", width: "100%", textAlign: "left", background: "transparent", border: "none", borderBottom: "1px solid #2a2a3a", color: "#fff", padding: 6, cursor: "pointer" }}>
                    {h.image_url ? <img src={h.image_url} alt="" style={{ width: 28, height: 39, objectFit: "cover", borderRadius: 3 }} /> : <div style={{ width: 28, height: 39 }} />}
                    <span style={{ flex: 1, fontSize: 13 }}>{h.name} <span style={{ color: "#777" }}>{h.set_code} {h.card_number && `#${h.card_number}`} {h.variant}</span></span>
                    <span style={{ color: "#ff6b35", fontWeight: 700, fontSize: 13 }}>R{Number(h.price).toFixed(2)}</span>
                    <span style={{ color: picked.some((p) => p.id === h.id) ? "#4ade80" : "#a0a0b0", fontSize: 12 }}>{picked.some((p) => p.id === h.id) ? "✓ added" : "+ add"}</span>
                  </button>
                ))}
              </div>
            )}
            {picked.length > 0 && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
                {picked.map((p) => (
                  <span key={p.id} style={{ background: "#0e0e16", border: "1px solid #2a2a3a", borderRadius: 16, color: "#fff", fontSize: 12, padding: "4px 10px" }}>
                    {p.name} {p.set_code} {p.card_number && `#${p.card_number}`} {p.variant}{" "}
                    <button onClick={() => setPicked((x) => x.filter((y) => y.id !== p.id))} style={{ background: "none", border: "none", color: "#ff6b6b", cursor: "pointer" }}>✕</button>
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
        <button disabled={busy} onClick={create} style={{ ...btn("#ff6b35"), marginTop: 12 }}>{busy ? "Creating…" : "Create sale"}</button>
        {error && <div style={{ color: "#ff6b6b", marginTop: 8 }}>{error}</div>}
        {msg && <div style={{ color: "#4ade80", marginTop: 8, fontWeight: 700 }}>{msg}</div>}
      </div>

      <div style={{ display: "grid", gap: 8 }}>
        {rows.length === 0 && <div style={{ color: "#a0a0b0" }}>No sales yet.</div>}
        {rows.map((s) => (
          <div key={s.id} style={{ ...card, display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ color: "#fff", minWidth: 220, flex: 1 }}>
              <div style={{ fontWeight: 800 }}>
                {s.name} <span style={{ color: "#ff6b35" }}>· {s.percent}% off</span>{" "}
                <span style={{ background: STATE_COLOR[s.state], borderRadius: 4, fontSize: 10, padding: "2px 6px", textTransform: "uppercase" }}>{s.state}</span>
              </div>
              <div style={{ color: "#a0a0b0", fontSize: 12 }}>
                {fmtDT(s.starts_at)} → {fmtDT(s.ends_at)} ·{" "}
                {s.scope === "site" ? "Whole site" : s.scope === "sets" ? `Sets: ${s.sets.map((x) => x.code).join(", ")}` : `${s.product_count} chosen item(s)`}
              </div>
            </div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {s.state === "live" && <button onClick={() => act(s, "end_now")} style={btn("#b45309")}>End now</button>}
              {s.state !== "ended" && <button onClick={() => act(s, "toggle")} style={btn(s.active ? "#2a2a3a" : "#16a34a")}>{s.active ? "Switch off" : "Switch on"}</button>}
              <button onClick={() => act(s, "delete")} style={btn("#dc2626")}>Delete</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
