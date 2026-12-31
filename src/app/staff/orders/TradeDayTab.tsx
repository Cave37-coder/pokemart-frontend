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
  price: number; stock: number; image_url: string; condition: string; type?: string;
}
type Kind = "cards" | "accessories" | "sealed";
interface Facets { sets?: string[]; types?: string[]; categories?: [string, string][] }
export interface SetOpt { code: string; name: string; release_date: string; era_code: string }
interface Meta { total: number; page: number; pages: number }

// Same set grouping + variant list as the Manual Invoice POS.
const ERA_ORDER = ["MEG", "SV", "SWSH", "SM", "XY", "BW", "HGSS", "DP", "EX", "WotCO", "WotCL", "WotCN", "WotC", "OTHER", "PROMO"];
const ERA_LABELS: Record<string, string> = {
  MEG: "Mega Evolution", SV: "Scarlet & Violet", SWSH: "Sword & Shield", SM: "Sun & Moon", XY: "XY Era",
  BW: "Black & White", HGSS: "HG&SS", DP: "D&P / Platinum", EX: "EX Era", WotCO: "e-Card", WotCL: "Legendary",
  WotCN: "Neo", WotC: "WotC Base", OTHER: "Special / Other", PROMO: "Promos",
};
export const VARIANTS: [string, string][] = [
  ["N", "Normal"], ["H", "Holo"], ["RH", "Reverse Holo"], ["CH", "Cosmos Holo"], ["DE", "Deck Exclusive"],
  ["DEH", "Deck Exclusive Holo"], ["CI", "Cracked Ice Holo"], ["TI", "Tinsel Holo"], ["ST", "30th Celebration Stamp"],
  ["FE", "1st Edition"], ["PB", "Poke Ball"], ["MB", "Master Ball"], ["FB", "Friend Ball"], ["LB", "Love Ball"],
  ["QB", "Quick Ball"], ["DB", "Dusk Ball"], ["HR-EX", "Illustration Rare"], ["EX", "Double Rare"], ["GX", "GX"],
  ["V", "V"], ["VMAX", "VMAX"], ["VSTAR", "VSTAR"], ["RR", "Rainbow Rare"], ["RAD", "Radiant"],
];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const fmtRelease = (d: string) => { const p = (d || "").split("-"); return p.length === 3 ? `${MONTHS[parseInt(p[1], 10) - 1] || ""} ${p[0]}` : d || ""; };
export function groupSets(sets: SetOpt[]) {
  const sorted = sets.slice().sort((a, b) => (!a.release_date && !b.release_date ? 0 : !a.release_date ? 1 : !b.release_date ? -1 : b.release_date.localeCompare(a.release_date)));
  const byEra: Record<string, SetOpt[]> = {};
  sorted.forEach((s) => { (byEra[s.era_code || "OTHER"] = byEra[s.era_code || "OTHER"] || []).push(s); });
  const order = [...ERA_ORDER.filter((e) => byEra[e]), ...Object.keys(byEra).filter((e) => !ERA_ORDER.includes(e)).sort()];
  return order.map((e) => ({ era: e, label: ERA_LABELS[e] || e, sets: byEra[e] }));
}
const API_URL = process.env.NEXT_PUBLIC_API_URL || "https://pokemart-api-production.up.railway.app";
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
  const [sets, setSets] = useState<SetOpt[]>([]);
  const [setCode, setSetCode] = useState("");
  const [variant, setVariant] = useState("");
  const [kind, setKind] = useState<Kind>("cards");
  const [inStock, setInStock] = useState(true);          // In Stock (default) / Show All
  const [sealedSet, setSealedSet] = useState("");
  const [sealedType, setSealedType] = useState("");
  const [category, setCategory] = useState("");
  const [facets, setFacets] = useState<Facets>({});
  const [page, setPage] = useState(1);
  const [meta, setMeta] = useState<Meta>({ total: 0, page: 1, pages: 1 });
  const [results, setResults] = useState<SearchRow[]>([]);
  const [searching, setSearching] = useState(false);
  const [qty, setQty] = useState<Record<number, string>>({});
  const [price, setPrice] = useState<Record<number, string>>({});

  useEffect(() => {
    fetch(`${API_URL}/api/sets/`).then((r) => r.json()).then((d) => setSets(d.results || [])).catch(() => setSets([]));
  }, []);

  // Same behaviour as the Manual Invoice POS: any change of set / variant / term re-searches (term debounced);
  // no set chosen needs 2+ characters; 60 per page.
  useEffect(() => { setPage(1); }, [kind, inStock, setCode, variant, term, sealedSet, sealedType, category]);
  useEffect(() => {
    const q = term.trim();
    // cards: pick a set or type 2+ characters; sealed / accessories list straight away
    if (kind === "cards" && !setCode && q.length < 2) { setResults([]); setMeta({ total: 0, page: 1, pages: 1 }); return; }
    const t = setTimeout(async () => {
      setSearching(true);
      try {
        const qs = new URLSearchParams({ kind, in_stock: inStock ? "1" : "0" });
        if (q) qs.set("term", q);
        if (kind === "cards") { if (setCode) qs.set("set_code", setCode); if (variant) qs.set("variant", variant); }
        if (kind === "sealed") { if (sealedSet) qs.set("sealed_set", sealedSet); if (sealedType) qs.set("sealed_type", sealedType); }
        if (kind === "accessories" && category) qs.set("category", category);
        if (page > 1) qs.set("page", String(page));
        const res = await authFetch(`/api/orders/admin/card-search/?${qs}`);
        if (!res.ok) throw new Error();
        const d = await res.json();
        setResults(d.results || []); setMeta({ total: d.total || 0, page: d.page || 1, pages: d.pages || 1 });
        if (kind !== "cards") setFacets(d.facets || {});
      } catch (e) {
        setError(e instanceof SessionExpiredError ? "Session expired — please log in again." : "Search failed — check your connection.");
      } finally { setSearching(false); }
    }, 300);
    return () => clearTimeout(t);
  }, [kind, inStock, setCode, variant, term, page, sealedSet, sealedType, category]);

  const switchKind = (k: Kind) => { setKind(k); setTerm(""); setResults([]); setSetCode(""); setVariant(""); setSealedSet(""); setSealedType(""); setCategory(""); };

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

  const add = async (r: SearchRow) => {
    setMsg(""); setError("");
    try {
      const res = await authFetch("/api/orders/admin/trade-day/", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ product_id: r.id, quantity: Number(qty[r.id] || 1), price: price[r.id] || "" }),
      });
      let d: any = {};
      try { d = await res.json(); } catch { /* server error page */ }
      if (!res.ok) { setError(d.error || `Could not add the card (server error ${res.status}).`); window.scrollTo({ top: 0, behavior: "smooth" }); return; }
      setMsg(`${d.code} added to the bag — taken off the site. Print its sticker below.`);
      setResults((rs) => rs.map((x) => (x.id === r.id ? { ...x, stock: x.stock - d.quantity } : x)));
      load();
    } catch (e) {
      setError(e instanceof SessionExpiredError ? "Session expired — please log in again." : "Could not add the card — check your connection.");
    }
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
        {/* 1. Pokémon Cards  2. Accessories  3. Sealed   +   In Stock / Show All */}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 12 }}>
          {([["cards", "🃏 Pokémon Cards"], ["accessories", "🛡 Accessories"], ["sealed", "📦 Sealed"]] as [Kind, string][]).map(([k, l]) => (
            <button key={k} onClick={() => switchKind(k)} style={{
              ...btn, padding: "8px 14px", fontSize: 13, fontWeight: 700,
              background: kind === k ? "#ff6b35" : "#1c1c2b", color: kind === k ? "#fff" : "#a0a0b0", borderColor: kind === k ? "#ff6b35" : "#2a2a3a",
            }}>{l}</button>
          ))}
          <div style={{ marginLeft: "auto", display: "flex", border: "1px solid #2a2a3a", borderRadius: 6, overflow: "hidden" }}>
            {([[true, "✓ In Stock"], [false, "Show All"]] as [boolean, string][]).map(([v, l]) => (
              <button key={l} onClick={() => setInStock(v)} style={{
                ...btn, border: "none", borderRadius: 0, padding: "8px 14px", fontWeight: 700,
                background: inStock === v ? "#2fbf71" : "#1c1c2b", color: inStock === v ? "#0d0d12" : "#a0a0b0",
              }}>{l}</button>
            ))}
          </div>
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
          {kind === "cards" && (<>
            <select style={{ ...inp, flex: 1.6, minWidth: 200 }} value={setCode} onChange={(e) => setSetCode(e.target.value)}>
              <option value="">All sets (free search)</option>
              {groupSets(sets).map((g) => (
                <optgroup key={g.era} label={g.label}>
                  {g.sets.map((s) => (
                    <option key={s.code} value={s.code}>{s.name} [{s.code}]{s.release_date ? ` — ${fmtRelease(s.release_date)}` : ""}</option>
                  ))}
                </optgroup>
              ))}
            </select>
            <select style={{ ...inp, flex: 1, minWidth: 140 }} value={variant} onChange={(e) => setVariant(e.target.value)}>
              <option value="">All variants</option>
              {VARIANTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </>)}
          {kind === "sealed" && (<>
            <select style={{ ...inp, flex: 1.6, minWidth: 200 }} value={sealedSet} onChange={(e) => setSealedSet(e.target.value)}>
              <option value="">All sets</option>
              {(facets.sets || []).map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <select style={{ ...inp, flex: 1, minWidth: 140 }} value={sealedType} onChange={(e) => setSealedType(e.target.value)}>
              <option value="">All product types</option>
              {(facets.types || []).map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </>)}
          {kind === "accessories" && (
            <select style={{ ...inp, flex: 1, minWidth: 200 }} value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">All categories</option>
              {(facets.categories || []).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          )}
        </div>
        <input style={{ ...inp, width: "100%", marginBottom: 8 }} value={term}
          placeholder={kind === "cards" ? "Search cards by name or set... (2+ characters), or pick a set above to browse it"
            : kind === "sealed" ? "Search sealed products (e.g. Elite Trainer Box, Surging Sparks)…" : "Search accessories (e.g. sleeves, binder)…"}
          onChange={(e) => setTerm(e.target.value)} />
        <div style={{ fontSize: 11, color: "#888", marginBottom: 8, minHeight: 16 }}>
          {searching ? "Searching…" : results.length
            ? `${meta.total} result${meta.total === 1 ? "" : "s"}${meta.pages > 1 ? ` (showing ${results.length} on this page)` : ""}${inStock ? " in stock" : ""}`
            : (kind !== "cards" || setCode || term.trim().length >= 2) ? (inStock ? "Nothing in stock matches — try Show All." : "No matches.") : "Start typing to search, or choose a set to browse it."}
        </div>
        <div style={{ maxHeight: 520, overflowY: "auto", display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: 8, alignContent: "start" }}>
          {results.map((r) => {
            const meta2 = kind === "cards"
              ? [r.set_name, r.set_code && `[${r.set_code}]`, r.card_number && `#${r.card_number}`, r.variant && `(${r.variant})`].filter(Boolean).join(" ")
              : [r.set_name, r.type].filter(Boolean).join(" · ");
            return (
              <div key={r.id} style={{ display: "flex", gap: 10, background: "#1a1a24", border: `1px solid ${r.stock > 0 ? "#2fbf71" : "#333"}`, borderRadius: 8, padding: 10 }}>
                {r.image_url ? <img src={r.image_url} alt="" loading="lazy" style={{ width: 72, height: 100, objectFit: "contain", borderRadius: 4, background: "#12121A", flexShrink: 0 }} />
                  : <div style={{ width: 72, height: 100, borderRadius: 4, background: "#12121A", color: "#555", fontSize: 10, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>No image</div>}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 13, color: "#fff", marginBottom: 4 }}>
                    {r.name}
                    {r.condition && r.condition !== "NM" && <span style={{ marginLeft: 6, background: "#b26a00", color: "#fff", borderRadius: 4, padding: "1px 5px", fontSize: 10 }}>{r.condition} (played)</span>}
                  </div>
                  <div style={{ fontSize: 11, color: "#999", marginBottom: 6 }}>{meta2}</div>
                  <div style={{ fontSize: 11, marginBottom: 6, color: r.stock > 0 ? "#4ade80" : "#EF4444" }}>{r.stock > 0 ? `✓ In stock: ${r.stock}` : "Not in stock"}</div>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <span style={{ color: "#888", fontSize: 12 }}>R</span>
                    <input style={{ ...inp, width: 78, padding: 6, color: "#ff6b35", fontWeight: 700 }} type="number" step="0.01"
                      defaultValue={r.price.toFixed(2)} onChange={(e) => setPrice({ ...price, [r.id]: e.target.value })} />
                    <input style={{ ...inp, width: 44, padding: 6 }} type="number" min={1} max={r.stock} placeholder="1" title="Quantity"
                      value={qty[r.id] || ""} onChange={(e) => setQty({ ...qty, [r.id]: e.target.value })} />
                    <button style={{ ...btn, flex: "1 1 100%", whiteSpace: "nowrap", background: "#ff6b35", color: "#fff", border: "none", fontWeight: 700, padding: "8px 10px" }} disabled={r.stock < 1} onClick={() => add(r)}>+ Add to bag</button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        {meta.pages > 1 && (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10, marginTop: 10, fontSize: 12, color: "#aaa" }}>
            <button style={btn} disabled={meta.page <= 1} onClick={() => setPage(meta.page - 1)}>« Prev</button>
            <span>Page {meta.page} of {meta.pages}</span>
            <button style={btn} disabled={meta.page >= meta.pages} onClick={() => setPage(meta.page + 1)}>Next »</button>
          </div>
        )}
      </div>

      {/* bag */}
      <div style={{ display: "flex", gap: 10, alignItems: "center", marginBottom: 10, flexWrap: "wrap" }}>
        <label style={{ color: "#ccc", fontSize: 12 }}>
          <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> Show resolved cards too
        </label>
        <button style={btn} onClick={() => setSelected(open.map((i) => i.id))}>Select all in bag</button>
        <button style={btn} onClick={() => setSelected([])}>Clear</button>
        <a href="/staff/trade-flyer" target="_blank" rel="noreferrer" style={{ ...btn, marginLeft: "auto", textDecoration: "none", display: "inline-block" }}>🖼 Make flyer from the bag</a>
        <button style={btn} onClick={() => stickers(open)} disabled={open.length === 0}>🏷 Print all stickers ({open.length})</button>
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
