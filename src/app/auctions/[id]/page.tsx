"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { authFetch } from "@/lib/api";
import { auctionGet, countdown, rand } from "@/lib/auctions";

interface Media { id: number; kind: string; url: string }
interface Detail {
  id: number; title: string; description: string; state: string; media: Media[]; current_price: string; start_price: string; bid_step: string; next_min_bid: string;
  bid_count: number; buy_now_price: string | null; has_reserve: boolean; reserve_met: boolean; ends_at: string; starts_at: string; server_now: string; whatsapp: string;
  anti_snipe_minutes: number; payment_hours: number;
  bids: { bidder: string; amount: string; kind: string; at: string }[];
  mine: { max: string; leading: boolean } | null; you_won: boolean;
  my_offer: { id: number; amount: string; due_at: string; is_second_chance: boolean; payment_method: string; order_id: number | null; expired: boolean } | null;
}
const box: React.CSSProperties = { background: "#16161f", border: "1px solid #2a2a3a", borderRadius: 12, padding: 16 };
const btn = (bg: string): React.CSSProperties => ({ background: bg, border: "none", color: "#fff", padding: "12px 18px", borderRadius: 8, fontSize: 14, fontWeight: 700, cursor: "pointer" });

export default function AuctionPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [sel, setSel] = useState(0);
  const [now, setNow] = useState(Date.now());
  const skew = useRef(0);

  const load = useCallback(async () => {
    try {
      const r = await auctionGet(`/api/auctions/${id}/`);
      if (!r.ok) { setErr("Auction not found."); return; }
      const j: Detail = await r.json();
      skew.current = new Date(j.server_now).getTime() - Date.now();
      setD(j);
    } catch { setErr("Couldn't load this auction."); }
  }, [id]);
  useEffect(() => { load(); const t = setInterval(load, 8000); return () => clearInterval(t); }, [load]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now() + skew.current), 1000); return () => clearInterval(t); }, []);

  const post = async (path: string, body: object) => {
    if (!localStorage.getItem("access_token")) { router.push(`/auth/login`); return null; }
    setBusy(true); setMsg(""); setErr("");
    try {
      const r = await authFetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setErr(j.detail || "Something went wrong."); return null; }
      return j;
    } catch { router.push(`/auth/login`); return null; }
    finally { setBusy(false); }
  };

  const bid = async () => {
    const j = await post(`/api/auctions/${id}/bid/`, { max: amount });
    if (j) { setMsg(j.message + (j.extended ? " Time was extended." : "")); setAmount(""); load(); }
  };
  const buyNow = async () => {
    if (!d || !confirm(`Buy it now for ${rand(d.buy_now_price!)}? You'll need to pay by 18:00 tomorrow.`)) return;
    const j = await post(`/api/auctions/${id}/buy-now/`, {});
    if (j) { setMsg("It's yours! Choose how to pay below."); load(); }
  };
  const pay = async (method: "payfast" | "eft") => {
    const j = await post(`/api/auctions/${id}/pay/`, { method });
    if (j) router.push(method === "eft" ? `/orders/${j.order_id}?payment=eft` : `/orders/${j.order_id}`);
  };

  if (err && !d) return <div style={{ padding: 40, color: "#ef4444", textAlign: "center" }}>{err} <Link href="/auctions" style={{ color: "#ff6b35" }}>Back</Link></div>;
  if (!d) return <div style={{ padding: 40, color: "#a0a0b0", textAlign: "center" }}>Loading…</div>;

  const left = new Date(d.ends_at).getTime() - now;
  const live = d.state === "live" && left > 0;
  const upcoming = d.state === "upcoming";
  const imgs = d.media; const cur = imgs[Math.min(sel, imgs.length - 1)];
  const price = d.bid_count ? d.current_price : d.start_price;
  const offerLeft = d.my_offer ? new Date(d.my_offer.due_at).getTime() - now : 0;

  return (
    <div style={{ maxWidth: 1000, margin: "0 auto", padding: "20px 16px", color: "#fff" }}>
      <Link href="/auctions" style={{ color: "#a0a0b0", fontSize: 13, textDecoration: "none" }}>← All auctions</Link>
      <h1 style={{ fontSize: 24, fontWeight: 800, margin: "8px 0 16px" }}>{d.title}</h1>
      <div style={{ display: "flex", gap: 20, flexWrap: "wrap", alignItems: "flex-start" }}>
        <div style={{ flex: "1 1 360px", minWidth: 0 }}>
          <div style={{ ...box, padding: 8, background: "#0e0e16", textAlign: "center" }}>
            {!cur ? <div style={{ padding: 60, color: "#555" }}>No photos yet</div>
              : cur.kind === "video" ? <video src={cur.url} controls playsInline style={{ maxWidth: "100%", maxHeight: 520 }} />
              : <img src={cur.url} alt={d.title} style={{ maxWidth: "100%", maxHeight: 520, objectFit: "contain" }} />}
          </div>
          {imgs.length > 1 && (
            <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
              {imgs.map((m, i) => (
                <button key={m.id} onClick={() => setSel(i)} style={{ width: 64, height: 84, padding: 0, border: i === sel ? "2px solid #ff6b35" : "1px solid #2a2a3a", borderRadius: 6, background: "#0e0e16", cursor: "pointer", overflow: "hidden", color: "#fff", fontSize: 11 }}>
                  {m.kind === "video" ? "▶ Video" : <img src={m.url} alt={m.kind} style={{ width: "100%", height: "100%", objectFit: "cover" }} />}
                </button>
              ))}
            </div>
          )}
          {d.description && <p style={{ color: "#c0c0d0", fontSize: 14, whiteSpace: "pre-wrap", marginTop: 16 }}>{d.description}</p>}
        </div>

        <div style={{ flex: "1 1 320px", minWidth: 0, display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={box}>
            <div style={{ color: "#a0a0b0", fontSize: 12 }}>{d.bid_count ? "Current bid" : "Starting bid"}</div>
            <div style={{ fontSize: 34, fontWeight: 800, color: "#ff6b35" }}>{rand(price)}</div>
            <div style={{ fontSize: 13, color: "#a0a0b0", marginTop: 4 }}>
              {d.bid_count} bid{d.bid_count === 1 ? "" : "s"}
              {d.has_reserve && <> · {d.reserve_met ? <span style={{ color: "#16a34a" }}>Reserve met</span> : <span style={{ color: "#f59e0b" }}>Reserve not met</span>}</>}
            </div>
            <div style={{ fontSize: 18, fontWeight: 700, marginTop: 10, color: live && left < 3600e3 ? "#ef4444" : "#fff" }}>
              {upcoming ? `Starts ${new Date(d.starts_at).toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg" })}` : live ? `⏱ ${countdown(left)}` : "Auction ended"}
            </div>
            {live && <div style={{ fontSize: 11, color: "#777" }}>Ends {new Date(d.ends_at).toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg" })} · a bid in the last {d.anti_snipe_minutes} min extends it</div>}
          </div>

          {d.mine && live && (
            <div style={{ ...box, borderColor: d.mine.leading ? "#16a34a" : "#ef4444" }}>
              {d.mine.leading ? <b style={{ color: "#16a34a" }}>✓ You&apos;re the highest bidder</b> : <b style={{ color: "#ef4444" }}>You&apos;ve been outbid</b>}
              <div style={{ fontSize: 13, color: "#a0a0b0" }}>Your max bid: {rand(d.mine.max)}</div>
            </div>
          )}

          {live && (
            <div style={box}>
              <label style={{ fontSize: 12, color: "#a0a0b0" }}>Your max bid (min {rand(d.next_min_bid)}, steps of {rand(d.bid_step)})</label>
              <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
                <input type="number" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={d.next_min_bid}
                  style={{ flex: 1, minWidth: 0, background: "#0e0e16", border: "1px solid #2a2a3a", borderRadius: 8, color: "#fff", padding: "12px", fontSize: 16 }} />
                <button disabled={busy || !amount} onClick={bid} style={{ ...btn("#ff6b35"), opacity: busy || !amount ? 0.5 : 1 }}>Place bid</button>
              </div>
              <div style={{ fontSize: 11, color: "#777", marginTop: 6 }}>We bid for you only as high as needed, up to your max. Your max stays private.</div>
              {d.buy_now_price && (!d.bid_count || Number(d.current_price) < Number(d.buy_now_price)) &&
                <button disabled={busy} onClick={buyNow} style={{ ...btn("#16a34a"), width: "100%", marginTop: 12 }}>Buy it now · {rand(d.buy_now_price)}</button>}
            </div>
          )}

          {(msg || err) && <div style={{ fontSize: 13, color: err ? "#ef4444" : "#16a34a" }}>{err || msg}</div>}

          {d.my_offer && !d.my_offer.expired && (
            <div style={{ ...box, borderColor: "#ff6b35" }}>
              <b style={{ fontSize: 16 }}>{d.my_offer.is_second_chance ? "It's yours if you want it!" : "🎉 You won!"}</b>
              <div style={{ fontSize: 14, margin: "6px 0" }}>Pay <b>{rand(d.my_offer.amount)}</b> by <b>18:00 tomorrow</b> — <b style={{ color: offerLeft < 3600e3 ? "#ef4444" : "#fff" }}>{countdown(offerLeft)}</b> left, or it goes to the next bidder.</div>
              {d.my_offer.order_id ? (
                <Link href={`/orders/${d.my_offer.order_id}${d.my_offer.payment_method === "eft" ? "?payment=eft" : ""}`} style={{ ...btn("#ff6b35"), display: "inline-block", textDecoration: "none" }}>Continue to payment ({d.my_offer.payment_method === "eft" ? "EFT" : "PayFast"})</Link>
              ) : (
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button disabled={busy} onClick={() => pay("payfast")} style={btn("#ff6b35")}>Pay with PayFast</button>
                  <button disabled={busy} onClick={() => pay("eft")} style={btn("#2563eb")}>Pay by EFT</button>
                </div>
              )}
              <div style={{ fontSize: 12, color: "#a0a0b0", marginTop: 8 }}>EFT: send your proof of payment to WhatsApp {d.whatsapp}. Switching method? Pick again.</div>
              {d.my_offer.order_id && <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                <button disabled={busy} onClick={() => pay("payfast")} style={{ ...btn("#2a2a3a"), padding: "6px 10px", fontSize: 12 }}>Use PayFast</button>
                <button disabled={busy} onClick={() => pay("eft")} style={{ ...btn("#2a2a3a"), padding: "6px 10px", fontSize: 12 }}>Use EFT</button></div>}
            </div>
          )}
          {d.you_won && !d.my_offer && d.state === "ended" && <div style={{ ...box, borderColor: "#16a34a", color: "#16a34a" }}>✓ You won this auction.</div>}

          <div style={box}>
            <div style={{ fontWeight: 700, marginBottom: 8, fontSize: 14 }}>Bid history</div>
            {d.bids.length === 0 ? <div style={{ color: "#777", fontSize: 13 }}>No bids yet. Be the first!</div> :
              d.bids.map((b, i) => (
                <div key={i} style={{ display: "flex", justifyContent: "space-between", fontSize: 13, padding: "4px 0", borderTop: i ? "1px solid #22222e" : "none", color: i === 0 ? "#fff" : "#a0a0b0" }}>
                  <span>{b.bidder}{b.kind === "auto" ? " (auto)" : b.kind === "buynow" ? " (buy now)" : ""}</span><span>{rand(b.amount)}</span>
                </div>))}
          </div>
        </div>
      </div>
    </div>
  );
}
