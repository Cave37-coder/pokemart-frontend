"use client";
import { useCallback, useEffect, useState } from "react";
import { authFetch, SessionExpiredError } from "@/lib/api";
import { EFT_DETAILS } from "@/lib/bankingDetails";
import { shareLabelPngs } from "@/lib/downloadLabel";
import { VARIANTS, fmtRelease, groupSets, type SetOpt } from "./TradeDayTab";

// Michael, 2026-12-31: claim sales run on WhatsApp / Facebook. Add cards (priced 1.1 x TCG x condition %), share a
// 40x30 sticker per card to Labelnize from the phone, record who claimed what (24 hours to pay), mark paid -> Manual
// Invoice. Backend: pokemart-api/orders/claim_sale.py.

interface Item {
  id: number; code: string; name: string; set_name: string; card_number: string; variant: string; condition: string;
  price: number; site_price: number; from_stock: boolean; status: "available" | "claimed" | "sold";
  claimed_by: string; claimed_phone: string; claimed_via: string; pay_by: string | null; overdue: boolean;
  invoice_number: string; image_url: string;
}
interface Row {
  id: number; name: string; set_name: string; set_code: string; card_number: string; variant: string; price: number;
  stock: number; image_url: string; condition: string; claim_prices: Record<string, number>; price_source: "tcg" | "site" | "none";
}
interface Group { key: string; name: string; phone: string; via: string; items: Item[]; total: number; payBy: string; overdue: boolean }

const URL_BASE = "/api/orders/admin/claim-sale/";
const API_URL = process.env.NEXT_PUBLIC_API_URL || "https://pokemart-api-production.up.railway.app";
const CONDITIONS = ["NM", "LP", "MP", "HP", "DMG"];
const money = (n: number) => `R${n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, " ")}`;
const when = (iso: string) => new Date(iso).toLocaleString("en-ZA", {
  timeZone: "Africa/Johannesburg", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false,
});
const describe = (i: { set_name: string; card_number: string; variant: string }) =>
  [i.set_name, i.card_number && `#${i.card_number}`, i.variant && `[${i.variant}]`].filter(Boolean).join(" ");
const problem = (e: unknown, text: string) => (e instanceof SessionExpiredError ? "Session expired — please log in again." : text);

const inp: React.CSSProperties = { background: "#14141f", border: "1px solid #2a2a3a", color: "#fff", padding: "8px 10px", borderRadius: 6, fontSize: 13 };
const btn: React.CSSProperties = { background: "#1c1c2b", border: "1px solid #2a2a3a", color: "#ddd", padding: "8px 12px", borderRadius: 6, fontSize: 12, cursor: "pointer" };
const panel: React.CSSProperties = { background: "#14141f", border: "1px solid #2a2a3a", borderRadius: 10, padding: 14, marginBottom: 16 };
const heading: React.CSSProperties = { color: "#fff", fontSize: 15, fontWeight: 700, margin: "0 0 10px" };

function groupClaims(items: Item[]): Group[] {
  const groups = new Map<string, Group>();
  for (const i of items) {
    const key = i.claimed_by.toLowerCase();
    const g = groups.get(key) || { key, name: i.claimed_by, phone: "", via: i.claimed_via, items: [], total: 0, payBy: i.pay_by || "", overdue: false };
    g.items.push(i);
    g.total += i.price;
    g.phone = g.phone || i.claimed_phone;
    g.overdue = g.overdue || i.overdue;
    if (i.pay_by && i.pay_by < g.payBy) g.payBy = i.pay_by;
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => a.payBy.localeCompare(b.payBy));
}

export default function ClaimSaleTab() {
  const [items, setItems] = useState<Item[]>([]);
  const [summary, setSummary] = useState<Record<string, { cards: number; value: number }>>({});
  const [showSold, setShowSold] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [selected, setSelected] = useState<number[]>([]);
  const [customer, setCustomer] = useState("");
  const [phone, setPhone] = useState("");
  const [via, setVia] = useState("whatsapp");

  const [fromStock, setFromStock] = useState(true);
  const [sets, setSets] = useState<SetOpt[]>([]);
  const [setCode, setSetCode] = useState("");
  const [variant, setVariant] = useState("");
  const [term, setTerm] = useState("");
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [results, setResults] = useState<Row[]>([]);
  const [searching, setSearching] = useState(false);
  const [cond, setCond] = useState<Record<number, string>>({});
  const [qty, setQty] = useState<Record<number, string>>({});
  const [price, setPrice] = useState<Record<string, string>>({});   // key: card id + condition

  const load = useCallback(async () => {
    try {
      const res = await authFetch(`${URL_BASE}${showSold ? "?sold=1" : ""}`);
      if (!res.ok) throw new Error();
      const d = await res.json();
      setItems(d.results || []); setSummary(d.summary || {});
    } catch (e) { setError(problem(e, "Failed to load the claim sale.")); } finally { setLoading(false); }
  }, [showSold]);
  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    fetch(`${API_URL}/api/sets/`).then((r) => r.json()).then((d) => setSets(d.results || [])).catch(() => setSets([]));
  }, []);

  useEffect(() => {
    const q = term.trim();
    let stale = false;
    const t = setTimeout(async () => {
      if (!setCode && q.length < 2) { setResults([]); setPages(1); return; }
      setSearching(true);
      try {
        const qs = new URLSearchParams({ kind: "cards", in_stock: fromStock ? "1" : "0", page: String(page) });
        if (q) qs.set("term", q);
        if (setCode) qs.set("set_code", setCode);
        if (variant) qs.set("variant", variant);
        const res = await authFetch(`${URL_BASE}search/?${qs}`);
        if (!res.ok) throw new Error();
        const d = await res.json();
        if (!stale) { setResults(d.results || []); setPages(d.pages || 1); }
      } catch (e) { if (!stale) setError(problem(e, "Search failed — check your connection.")); }
      finally { if (!stale) setSearching(false); }
    }, 300);
    return () => { stale = true; clearTimeout(t); };
  }, [fromStock, setCode, variant, term, page]);

  const post = async (path: string, body: object) => {
    setBusy(true); setError(""); setMsg("");
    try {
      const res = await authFetch(URL_BASE + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setError(d.error || `That didn't work (server error ${res.status}).`); return null; }
      await load();
      return d;
    } catch (e) { setError(problem(e, "Could not save — check your connection.")); return null; }
    finally { setBusy(false); }
  };

  const add = async (r: Row) => {
    const c = fromStock ? r.condition || "NM" : cond[r.id] || "NM";
    const d = await post("", { product_id: r.id, from_stock: fromStock, condition: c, quantity: Number(qty[r.id] || 1), price: price[`${r.id}-${c}`] || "" });
    if (!d) return;
    const added: Item[] = d.items;
    if (fromStock) setResults((rs) => rs.map((x) => (x.id === r.id ? { ...x, stock: x.stock - added.length } : x)));
    setMsg(`${added.map((i) => i.code).join(", ")} added at ${money(added[0].price)}.`);
  };

  const act = async (action: string, ids: number[], extra: object = {}) => {
    const d = await post("action/", { action, ids, ...extra });
    if (d) setSelected([]);
    return d;
  };
  const claim = async () => {
    if (await act("claim", chosen.map((i) => i.id), { customer_name: customer, phone, via })) { setCustomer(""); setPhone(""); }
  };
  const paid = async (g: Group, action: "sold_eft" | "sold_cash") => {
    if (!window.confirm(`${g.name} paid ${money(g.total)} by ${action === "sold_eft" ? "EFT" : "cash"}? This creates a paid Manual Invoice.`)) return;
    const d = await act(action, g.items.map((i) => i.id));
    if (d) setMsg(`${g.name}: ${d.invoice_number} created for ${money(d.total)} — find it under Manual Invoices.`);
  };
  const giveBack = async (list: Item[]) => {
    const fresh = list.filter((i) => !i.from_stock).length;
    if (!window.confirm(`Return ${list.length} unsold card(s) to the site?${fresh ? ` ${fresh} new card(s) will be loaded into site stock.` : ""}`)) return;
    const d = await act("returned", list.map((i) => i.id));
    if (d) setMsg(`${d.count} card(s) back on the site${d.loaded ? `, ${d.loaded} of them loaded as new stock` : ""}.`);
  };
  const stickers = async (list: Item[]) => {
    const m = await shareLabelPngs(list.map((i) => ({ path: `${URL_BASE}${i.id}/label/`, filename: `${i.code}.png` })));
    if (m) setError(m);
  };
  const copyMessage = async (g: Group) => {
    const text = [
      `Hi ${g.name}, thanks for your claims! 🎉`, "",
      ...g.items.map((i) => `${i.code} ${i.name} (${describe(i)}, ${i.condition}) - ${money(i.price)}`), "",
      `Total: ${money(g.total)}`, `Please pay by ${when(g.payBy)}.`, "",
      `${EFT_DETAILS.name}`, `${EFT_DETAILS.bank} (${EFT_DETAILS.type})`, `Acc: ${EFT_DETAILS.acc}`, `Branch: ${EFT_DETAILS.branch}`,
      `Reference: ${g.items[0].code} ${g.name}`, "", "Please send proof of payment here. Delivery is not included.",
    ].join("\n");
    try { await navigator.clipboard.writeText(text); setMsg(`Message for ${g.name} copied — paste it in the chat.`); }
    catch { window.prompt("Copy this message:", text); }
  };

  const available = items.filter((i) => i.status === "available");
  const claims = groupClaims(items.filter((i) => i.status === "claimed"));
  const sold = items.filter((i) => i.status === "sold");
  const chosen = available.filter((i) => selected.includes(i.id));
  const toggle = (id: number) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  return (
    <div>
      <p style={{ color: "#888", fontSize: 12, margin: "0 0 14px" }}>
        Price = 1.1 × TCG × condition %. Every card gets its own CS-number and sticker. Cards are taken <b>off the site</b> while
        they are in the sale; unsold cards go back with Return to site, and new stock is loaded at the same time. Customers have 24 hours to pay after claiming.
      </p>
      {error && <div role="alert" style={{ color: "#EF4444", fontSize: 13, marginBottom: 10 }}>{error}</div>}
      {msg && <div role="status" style={{ color: "#4ade80", fontSize: 13, marginBottom: 10 }}>{msg}</div>}

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 16 }}>
        {([["available", "Available", "#ff6b35"], ["claimed", "Awaiting payment", "#eab308"], ["sold", "Sold", "#2fbf71"]] as const).map(([k, l, c]) => (
          <div key={k} style={{ ...panel, marginBottom: 0, padding: "10px 14px", borderLeft: `4px solid ${c}` }}>
            <div style={{ color: "#888", fontSize: 11 }}>{l}</div>
            <div style={{ color: "#fff", fontWeight: 700 }}>{summary[k]?.cards || 0} · {money(summary[k]?.value || 0)}</div>
          </div>
        ))}
      </div>

      {claims.length > 0 && (
        <div style={panel}>
          <h2 style={heading}>Claims to be paid</h2>
          {claims.map((g) => (
            <div key={g.key} style={{ border: `1px solid ${g.overdue ? "#EF4444" : "#2a2a3a"}`, borderRadius: 8, padding: 12, marginBottom: 10 }}>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "baseline" }}>
                <b style={{ color: "#fff", fontSize: 15 }}>{g.name}</b>
                <span style={{ color: "#888", fontSize: 12 }}>{[g.via === "facebook" ? "Facebook" : g.via === "whatsapp" ? "WhatsApp" : "", g.phone].filter(Boolean).join(" · ")}</span>
                <b style={{ color: "#ff6b35", marginLeft: "auto" }}>{money(g.total)}</b>
              </div>
              <div style={{ color: g.overdue ? "#EF4444" : "#eab308", fontSize: 12, margin: "4px 0 8px", fontWeight: g.overdue ? 700 : 400 }}>
                {g.overdue ? "OVERDUE — was due" : "Pay by"} {when(g.payBy)}
              </div>
              {g.items.map((i) => (
                <div key={i.id} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 12, color: "#ddd", padding: "4px 0" }}>
                  <span style={{ color: "#ff6b35", fontWeight: 700 }}>{i.code}</span>
                  <span style={{ flex: 1, minWidth: 0 }}>{i.name} <span style={{ color: "#777" }}>{describe(i)} {i.condition}</span>{i.overdue && <b style={{ color: "#EF4444" }}> overdue</b>}</span>
                  <span>{money(i.price)}</span>
                  <button style={{ ...btn, padding: "5px 8px" }} disabled={busy} onClick={() => { if (window.confirm(`Release ${i.code}? It becomes available again.`)) act("release", [i.id]); }}>Release</button>
                </div>
              ))}
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
                <button style={{ ...btn, background: "#1565c0", color: "#fff" }} disabled={busy} onClick={() => paid(g, "sold_eft")}>🏦 Paid – EFT</button>
                <button style={{ ...btn, background: "#1b5e20", color: "#fff" }} disabled={busy} onClick={() => paid(g, "sold_cash")}>💵 Paid – Cash</button>
                <button style={btn} onClick={() => copyMessage(g)}>📋 Copy payment message</button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div style={panel}>
        <h2 style={heading}>Available ({available.length})</h2>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
          <button style={btn} onClick={() => setSelected(available.map((i) => i.id))}>Select all</button>
          <button style={btn} onClick={() => setSelected([])}>Clear</button>
          <button style={btn} disabled={busy || !available.length} title="Update unclaimed cards to today's TCG price (reprint their stickers after)" onClick={async () => {
            const list = chosen.length ? chosen : available;
            if (!window.confirm(`Update ${list.length} unclaimed card(s) to today's TCG price? Prices you typed in are replaced too.`)) return;
            const d = await act("reprice", list.map((i) => i.id));
            if (d) setMsg(`${d.changed} price(s) changed${d.skipped ? `, ${d.skipped} without a TCG price left as is` : ""}. Reprint the stickers that changed.`);
          }}>↻ Update prices{chosen.length ? ` (${chosen.length})` : ""}</button>
        </div>

        {chosen.length > 0 && (
          <div style={{ ...panel, borderColor: "#ff6b35", display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <b style={{ color: "#fff", fontSize: 13, flexBasis: "100%" }}>{chosen.length} selected · {money(chosen.reduce((a, i) => a + i.price, 0))}</b>
            <input style={{ ...inp, flex: 1, minWidth: 140 }} aria-label="Claimed by" placeholder="Claimed by (name)" value={customer} onChange={(e) => setCustomer(e.target.value)} />
            <input style={{ ...inp, flex: 1, minWidth: 130 }} aria-label="Cell number" type="tel" placeholder="Cell (optional)" value={phone} onChange={(e) => setPhone(e.target.value)} />
            <select style={inp} aria-label="Claimed on" value={via} onChange={(e) => setVia(e.target.value)}>
              <option value="whatsapp">WhatsApp</option><option value="facebook">Facebook</option>
            </select>
            <button style={{ ...btn, background: "#ff6b35", color: "#fff", fontWeight: 700 }} disabled={busy || !customer.trim()} onClick={claim}>🙋 Claim</button>
            <button style={btn} onClick={() => stickers(chosen)}>🏷 Stickers 40×30</button>
            <button style={btn} disabled={busy} onClick={() => giveBack(chosen)}>↩ Return to site</button>
            {chosen.every((i) => !i.from_stock) && <button style={btn} disabled={busy} title="Added by mistake: delete without loading stock" onClick={() => { if (window.confirm(`Delete ${chosen.length} new card(s) without loading them into stock?`)) act("remove", chosen.map((i) => i.id)); }}>✕ Delete</button>}
          </div>
        )}

        {loading ? <div style={{ color: "#777", fontSize: 13 }}>Loading…</div> : available.length === 0 && <div style={{ color: "#777", fontSize: 13 }}>No cards yet — add some below.</div>}
        {available.map((i) => (
          <div key={i.id} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", borderTop: "1px solid #2a2a3a", padding: "8px 0" }}>
            <label style={{ display: "flex", gap: 8, alignItems: "center", flex: "1 1 220px", minWidth: 0, cursor: "pointer" }}>
              <input type="checkbox" checked={selected.includes(i.id)} onChange={() => toggle(i.id)} />
              <span style={{ fontSize: 13, color: "#ddd" }}>
                <b style={{ color: "#ff6b35" }}>{i.code}</b> {i.name}
                <span style={{ display: "block", color: "#777", fontSize: 11 }}>
                  {describe(i)} · {i.condition}{i.from_stock ? "" : " · new stock"}
                  {i.from_stock && i.site_price > i.price && <span style={{ color: "#eab308" }}> · shop price is higher: {money(i.site_price)}</span>}
                </span>
              </span>
            </label>
            <span style={{ color: "#888", fontSize: 12, whiteSpace: "nowrap" }}>R <input key={i.price} style={{ ...inp, width: 90, color: "#ff6b35", fontWeight: 700 }} type="number" step="0.01" min="0" aria-label={`Price of ${i.code}`} defaultValue={i.price.toFixed(2)}
              onBlur={async (e) => { const el = e.target; if (Number(el.value) !== i.price && !(await act("set_price", [i.id], { price: el.value }))) el.value = i.price.toFixed(2); }} /></span>
            <button style={btn} title="40x30 mm sticker: opens the share sheet, pick Labelnize" onClick={() => stickers([i])}>🏷 40×30</button>
          </div>
        ))}
      </div>

      <div style={panel}>
        <h2 style={heading}>Add cards</h2>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
          {([[true, "✓ From site stock"], [false, "+ New stock"]] as [boolean, string][]).map(([v, l]) => (
            <button key={l} aria-pressed={fromStock === v} onClick={() => { setFromStock(v); setPage(1); setResults([]); }} style={{ ...btn, fontWeight: 700, background: fromStock === v ? "#ff6b35" : "#1c1c2b", color: fromStock === v ? "#fff" : "#a0a0b0" }}>{l}</button>
          ))}
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
          <select style={{ ...inp, flex: 1.6, minWidth: 180 }} aria-label="Set" value={setCode} onChange={(e) => { setSetCode(e.target.value); setPage(1); }}>
            <option value="">All sets</option>
            {groupSets(sets).map((g) => (
              <optgroup key={g.era} label={g.label}>
                {g.sets.map((s) => <option key={s.code} value={s.code}>{s.name} [{s.code}]{s.release_date ? ` — ${fmtRelease(s.release_date)}` : ""}</option>)}
              </optgroup>
            ))}
          </select>
          <select style={{ ...inp, flex: 1, minWidth: 130 }} aria-label="Variant" value={variant} onChange={(e) => { setVariant(e.target.value); setPage(1); }}>
            <option value="">All variants</option>
            {VARIANTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        <input style={{ ...inp, width: "100%", marginBottom: 8 }} aria-label="Search cards" value={term} placeholder="Card name (2+ letters), or pick a set above" onChange={(e) => { setTerm(e.target.value); setPage(1); }} />
        <div style={{ fontSize: 11, color: "#888", marginBottom: 8, minHeight: 16 }}>
          {searching ? "Searching…" : !results.length && (setCode || term.trim().length >= 2) ? "No matches." : ""}
        </div>
        <div style={{ maxHeight: 560, overflowY: "auto", display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(260px, 100%), 1fr))", gap: 8 }}>
          {results.map((r) => {
            const c = fromStock ? r.condition || "NM" : cond[r.id] || "NM";
            const k = `${r.id}-${c}`;
            const p = r.claim_prices[c];
            return (
              <div key={r.id} style={{ display: "flex", gap: 10, background: "#1a1a24", border: "1px solid #333", borderRadius: 8, padding: 10 }}>
                {r.image_url ? <img src={r.image_url} alt="" loading="lazy" style={{ width: 72, height: 100, objectFit: "contain", flexShrink: 0 }} />
                  : <div style={{ width: 72, height: 100, background: "#12121A", color: "#777", fontSize: 10, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>No image</div>}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 13, color: "#fff" }}>{r.name}</div>
                  <div style={{ fontSize: 11, color: "#999", margin: "3px 0" }}>{describe(r)}</div>
                  <div style={{ fontSize: 11, color: "#999", marginBottom: 6 }}>
                    {fromStock ? `${c} · ${r.stock} in stock · ` : ""}
                    {r.price_source === "tcg" ? "1.1 × TCG" : r.price_source === "site" ? <span style={{ color: "#eab308" }}>No TCG price, based on shop price</span> : <span style={{ color: "#eab308" }}>No price, type one</span>}
                  </div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {!fromStock && (
                      <select style={{ ...inp, padding: 6 }} aria-label={`Condition of ${r.name}`} value={c} onChange={(e) => setCond({ ...cond, [r.id]: e.target.value })}>
                        {CONDITIONS.map((x) => <option key={x} value={x}>{x}</option>)}
                      </select>
                    )}
                    <input style={{ ...inp, width: 84, padding: 6, color: "#ff6b35", fontWeight: 700 }} type="number" step="0.01" min="0" placeholder="Price R" aria-label={`Price of ${r.name}`}
                      value={price[k] ?? (p ? p.toFixed(2) : "")} onChange={(e) => setPrice({ ...price, [k]: e.target.value })} />
                    <input style={{ ...inp, width: 48, padding: 6 }} type="number" min={1} max={fromStock ? r.stock : 50} placeholder="1" title="Quantity" aria-label={`Quantity of ${r.name}`}
                      value={qty[r.id] || ""} onChange={(e) => setQty({ ...qty, [r.id]: e.target.value })} />
                    <button style={{ ...btn, flex: "1 1 100%", background: "#ff6b35", color: "#fff", fontWeight: 700 }} disabled={busy || (fromStock && r.stock < 1)} onClick={() => add(r)}>+ Add to claim sale</button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        {pages > 1 && (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10, marginTop: 10, fontSize: 12, color: "#aaa" }}>
            <button style={btn} disabled={page <= 1} onClick={() => setPage(page - 1)}>« Prev</button>
            <span>Page {page} of {pages}</span>
            <button style={btn} disabled={page >= pages} onClick={() => setPage(page + 1)}>Next »</button>
          </div>
        )}
      </div>

      <label style={{ color: "#ccc", fontSize: 12 }}><input type="checkbox" checked={showSold} onChange={(e) => setShowSold(e.target.checked)} /> Show sold cards</label>
      {showSold && sold.map((i) => (
        <div key={i.id} style={{ display: "flex", gap: 8, fontSize: 12, color: "#ccc", borderTop: "1px solid #2a2a3a", padding: "6px 0" }}>
          <b style={{ color: "#2fbf71" }}>{i.code}</b><span style={{ flex: 1 }}>{i.name} {i.condition} — {i.claimed_by}</span><span>{money(i.price)}</span><span>{i.invoice_number}</span>
        </div>
      ))}
    </div>
  );
}
