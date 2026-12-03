"use client";
import { useCallback, useEffect, useState } from "react";
import { authFetch, SessionExpiredError } from "@/lib/api";
import { downloadLabelPng } from "@/lib/downloadLabel";

// Michael, 2026-12-03: take cards to a trade day. Adding a card here takes it OFF the site (stock held),
// prints a 40x30 sticker, and each card is later resolved: Sold Cash / Sold EFT (creates a completed Manual
// Invoice), Traded (stock stays off; load what you got through Buying), or Returned (back on the site).
// Data: /api/orders/admin/trade-day/ (+ /action/, /<id>/label/). Card search reuses /buy-invoices/browse/.

interface TDItem {
  id: number; code: string; product_id: number | null; name: string; set_name: string; card_number: string;
  variant: string; condition: string; quantity: number; unit_price: number; line_total: number;
  status: string; status_display: string; note: string; invoice_number: string;
}
interface SearchRow {
  id: number; name: string; set_name: string; set_code: string; card_number: string; variant: string;
  price: number; stock: number; image_url: string;
}
interface Summary { [status: string]: { label: string; cards: number; value: number } }

const COLOR: Record<string, string> = {
  out: "#ff6b35", sold_cash: "#1b5e20", sold_eft: "#1565c0", traded: "#6a1b9a", returned: "#546e7a",
};
const money = (n: number) => `R${n.toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const inp: React.CSSProperties = { background: "#14141f", border: "1px solid #2a2a3a", color: "#fff", padding: "8px 10px", borderRadius: 6, fontSize: 13 };
const btn: React.CSSProperties = { background: "#1c1c2b", border: "1px solid #2a2a3a", color: "#ddd", padding: "6px 10px", borderRadius: 6, fontSize: 12, cursor: "pointer" };
const card: React.CSSProperties = { background: "#14141f", border: "1px solid #2a2a3a", borderRadius: 10, padding: 14, marginBottom: 16 };

export default function TradeDayTab() {
  const [items, setItems] = useState<TDItem[]>([]);
  const [summary, setSummary] = useState<Summary>({});
  const [showAll, setShowAll] = useState(false);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<number[]>([]);
  const [customer, setCustomer] = useState("");

  const [term, setTerm] = useState("");
  const [results, setResults] = useState<SearchRow[]>([]);
  const [searching, setSearching] = useState(false);
  const [qty, setQty] = useState<Record<number, string>>({});
  const [price, setPrice] = useState<Record<number, string>>({});

  const load = useCallback(async () => {
    try {
      const res = await authFetch(`/api/orders/admin/trade-day/?status=${showAll ? "all" : "out"}`);
      const d = await res.json();
      setItems(d.results || []); setSummary(d.summary || {}); setError("");
    } catch (e) {
      setError(e instanceof SessionExpiredError ? "Session expired — please log in again." : "Failed to load the bag.");
    } finally { setLoading(false); }
  }, [showAll]);
  useEffect(() => { load(); }, [load]);

  const search = async () => {
    if (term.trim().length < 2) return;
    setSearching(true);
    try {
      const res = await authFetch(`/api/orders/admin/buy-invoices/browse/?term=${encodeURIComponent(term.trim())}`);
      const d = await res.json();
      setResults(d.results || []);
    } catch { setError("Search failed."); } finally { setSearching(false); }
  };

  const add = async (r: SearchRow) => {
    setMsg(""); setError("");
    const res = await authFetch("/api/orders/admin/trade-day/", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ product_id: r.id, quantity: Number(qty[r.id] || 1), price: price[r.id] || "" }),
    });
    const d = await res.json();
    if (!res.ok) { setError(d.error || "Could not add the card."); return; }
    setMsg(`${d.code} added to the bag — taken off the site. Print its sticker below.`);
    setResults((rs) => rs.map((x) => (x.id === r.id ? { ...x, stock: x.stock - d.quantity } : x)));
    load();
  };

  const act = async (action: string, ids: number[], extra: Record<string, unknown> = {}) => {
    setMsg(""); setError("");
    const res = await authFetch("/api/orders/admin/trade-day/action/", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, ids, ...extra }),
    });
    const d = await res.json();
    if (!res.ok) { setError(d.error || "That didn't work."); return false; }
    if (d.invoice_number) setMsg(`Recorded as ${d.invoice_number} (${money(d.total)}).`);
    setSelected([]); load();
    return true;
  };

  const sticker = async (it: TDItem) => {
    const m = await downloadLabelPng(`/api/orders/admin/trade-day/${it.id}/label/`, `${it.code}.png`);
    if (m) setError(m);
  };
  const stickers = async (list: TDItem[]) => {
    for (const it of list) { await sticker(it); await new Promise((r) => setTimeout(r, 500)); }
  };

  const toggle = (id: number) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const open = items.filter((i) => i.status === "out");
  const chosen = items.filter((i) => selected.includes(i.id));
  const chosenOpen = chosen.filter((i) => i.status === "out");
  const chosenTotal = chosenOpen.reduce((a, i) => a + i.line_total, 0);

  return (
    <div>
      <p style={{ color: "#888", fontSize: 12, margin: "0 0 14px" }}>
        Cards you add here are taken <b>off the site</b> until you resolve them. Print a sticker for each, then mark them Sold, Traded or Returned.
      </p>
      {error && <div style={{ color: "#EF4444", fontSize: 13, marginBottom: 10 }}>{error}</div>}
      {msg && <div style={{ color: "#4ade80", fontSize: 13, marginBottom: 10 }}>{msg}</div>}

      {/* summary */}
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 16 }}>
        {Object.entries(summary).map(([k, s]) => (
          <div key={k} style={{ ...card, marginBottom: 0, padding: "10px 14px", borderLeft: `4px solid ${COLOR[k] || "#555"}` }}>
            <div style={{ color: "#888", fontSize: 11 }}>{s.label}</div>
            <div style={{ color: "#fff", fontWeight: 700 }}>{s.cards} card{s.cards === 1 ? "" : "s"} · {money(s.value)}</div>
          </div>
        ))}
        {Object.keys(summary).length === 0 && <div style={{ color: "#555", fontSize: 13 }}>The bag is empty — search a card below to start.</div>}
      </div>

      {/* add cards */}
      <div style={card}>
        <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
          <input style={{ ...inp, flex: 1 }} value={term} placeholder="Search a card to take with you (name, set, number)…"
            onChange={(e) => setTerm(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") search(); }} />
          <button style={btn} onClick={search} disabled={searching}>{searching ? "Searching…" : "Search"}</button>
        </div>
        {results.map((r) => (
          <div key={r.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 0", borderTop: "1px solid #2a2a3a" }}>
            {r.image_url ? <img src={r.image_url} alt="" width={36} style={{ borderRadius: 3 }} /> : <div style={{ width: 36 }} />}
            <div style={{ flex: 1, fontSize: 12, color: "#ddd" }}>
              {r.name} <span style={{ color: "#888" }}>· {r.set_name} #{r.card_number} {r.variant && `[${r.variant}]`}</span>
              <div style={{ color: r.stock > 0 ? "#888" : "#EF4444", fontSize: 11 }}>{r.stock} in stock · site price {money(r.price)}</div>
            </div>
            <input style={{ ...inp, width: 54 }} type="number" min={1} max={r.stock} placeholder="Qty" value={qty[r.id] || ""} onChange={(e) => setQty({ ...qty, [r.id]: e.target.value })} />
            <input style={{ ...inp, width: 90 }} type="number" placeholder={`R ${r.price}`} value={price[r.id] || ""} onChange={(e) => setPrice({ ...price, [r.id]: e.target.value })} />
            <button style={{ ...btn, background: "#ff6b35", color: "#fff", border: "none" }} disabled={r.stock < 1} onClick={() => add(r)}>Add to bag</button>
          </div>
        ))}
      </div>

      {/* bag */}
      <div style={{ display: "flex", gap: 10, alignItems: "center", marginBottom: 10, flexWrap: "wrap" }}>
        <label style={{ color: "#ccc", fontSize: 12 }}>
          <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> Show resolved cards too
        </label>
        <button style={btn} onClick={() => setSelected(open.map((i) => i.id))}>Select all in bag</button>
        <button style={btn} onClick={() => setSelected([])}>Clear</button>
        <button style={{ ...btn, marginLeft: "auto" }} onClick={() => stickers(open)} disabled={open.length === 0}>🏷 Print all stickers ({open.length})</button>
      </div>

      {chosenOpen.length > 0 && (
        <div style={{ ...card, borderColor: "#ff6b35", display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <b style={{ color: "#fff", fontSize: 13 }}>{chosenOpen.length} selected · {money(chosenTotal)}</b>
          <input style={{ ...inp, width: 180 }} placeholder="Buyer name (optional)" value={customer} onChange={(e) => setCustomer(e.target.value)} />
          <button style={{ ...btn, background: "#1b5e20", color: "#fff" }} onClick={() => act("sold_cash", selected, { customer_name: customer })}>💵 Sold – Cash</button>
          <button style={{ ...btn, background: "#1565c0", color: "#fff" }} onClick={() => act("sold_eft", selected, { customer_name: customer })}>🏦 Sold – EFT</button>
          <button style={{ ...btn, background: "#6a1b9a", color: "#fff" }} onClick={() => { const n = window.prompt("What did you get in the trade? (optional note)") ?? ""; act("traded", selected, { note: n }); }}>🔄 Traded</button>
          <button style={btn} onClick={() => act("returned", selected)}>↩ Return to site</button>
          <button style={btn} onClick={() => stickers(chosenOpen)}>🏷 Stickers</button>
        </div>
      )}

      {loading ? <div style={{ color: "#555", fontSize: 13 }}>Loading…</div> : items.length === 0 ? null : (
        <div style={card}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr style={{ borderBottom: "2px solid #2a2a3a" }}>
                {["", "Sticker", "Card", "Qty", "Price", "Status", ""].map((h, i) => (
                  <th key={i} style={{ textAlign: "left", padding: "6px 8px", fontSize: 10, color: "#888", textTransform: "uppercase" }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {items.map((it) => (
                <tr key={it.id} style={{ borderBottom: "1px solid #2a2a3a" }}>
                  <td style={{ padding: 8 }}>{it.status === "out" && <input type="checkbox" checked={selected.includes(it.id)} onChange={() => toggle(it.id)} />}</td>
                  <td style={{ padding: 8, fontSize: 12, color: "#ff6b35", fontWeight: 700 }}>{it.code}</td>
                  <td style={{ padding: 8, fontSize: 12, color: "#ddd" }}>
                    {it.name}
                    <div style={{ color: "#777", fontSize: 10 }}>{it.set_name} #{it.card_number} {it.variant && `[${it.variant}]`} {it.condition}{it.note ? ` · ${it.note}` : ""}{it.invoice_number ? ` · ${it.invoice_number}` : ""}</div>
                  </td>
                  <td style={{ padding: 8, fontSize: 12, color: "#ddd" }}>{it.quantity}</td>
                  <td style={{ padding: 8, fontSize: 12 }}>
                    {it.status === "out" ? (
                      <input style={{ ...inp, width: 84, padding: "4px 6px" }} type="number" defaultValue={it.unit_price}
                        onBlur={(e) => { if (Number(e.target.value) !== it.unit_price) act("set_price", [it.id], { price: e.target.value }); }} />
                    ) : <span style={{ color: "#ddd" }}>{money(it.unit_price)}</span>}
                  </td>
                  <td style={{ padding: 8 }}>
                    <span style={{ background: COLOR[it.status] || "#333", color: "#fff", padding: "2px 8px", borderRadius: 10, fontSize: 10, fontWeight: 700 }}>{it.status_display}</span>
                  </td>
                  <td style={{ padding: 8, display: "flex", gap: 4 }}>
                    <button style={btn} onClick={() => sticker(it)}>🏷</button>
                    {it.status === "out" && <button style={btn} title="Put back on the site and remove from the bag" onClick={() => { if (window.confirm(`Remove ${it.code} from the bag and put it back on the site?`)) act("remove", [it.id]); }}>✕</button>}
                    {(it.status === "traded" || it.status === "returned") && <button style={btn} title="Back into the bag" onClick={() => act("reopen", [it.id])}>↺</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
