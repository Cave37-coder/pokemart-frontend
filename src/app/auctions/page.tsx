"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { auctionGet, countdown, rand } from "@/lib/auctions";

interface A { id: number; title: string; state: string; thumb: string | null; current_price: string; bid_count: number; buy_now_price: string | null; starts_at: string; ends_at: string }

function Tile({ a, now }: { a: A; now: number }) {
  const live = a.state === "live", up = a.state === "upcoming";
  const left = new Date(a.ends_at).getTime() - now;
  return (
    <Link href={`/auctions/${a.id}`} style={{ textDecoration: "none", color: "#fff", background: "#16161f", border: "1px solid #2a2a3a", borderRadius: 12, overflow: "hidden", display: "block" }}>
      <div style={{ aspectRatio: "3/4", background: "#0e0e16", display: "flex", alignItems: "center", justifyContent: "center" }}>
        {a.thumb ? <img src={a.thumb} alt={a.title} style={{ width: "100%", height: "100%", objectFit: "contain" }} /> : <span style={{ color: "#555" }}>No photo</span>}
      </div>
      <div style={{ padding: 12 }}>
        <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 6 }}>{a.title}</div>
        <div style={{ fontSize: 20, fontWeight: 800, color: "#ff6b35" }}>{rand(a.current_price)}</div>
        <div style={{ fontSize: 12, color: "#a0a0b0", marginTop: 4 }}>
          {a.bid_count} bid{a.bid_count === 1 ? "" : "s"} · {live ? (left < 3600e3 ? <b style={{ color: "#ef4444" }}>{countdown(left)}</b> : countdown(left)) : up ? "Starts soon" : "Ended"}
        </div>
        {a.buy_now_price && live && <div style={{ fontSize: 11, color: "#16a34a", marginTop: 4 }}>Buy it now {rand(a.buy_now_price)}</div>}
      </div>
    </Link>
  );
}

export default function AuctionsPage() {
  const [d, setD] = useState<{ live: A[]; ended: A[] } | null>(null);
  const [err, setErr] = useState("");
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  useEffect(() => {
    const load = () => auctionGet("/api/auctions/").then((r) => r.json()).then(setD).catch(() => setErr("Couldn't load auctions."));
    load(); const t = setInterval(load, 30000); return () => clearInterval(t);
  }, []);
  const grid: React.CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(210px,1fr))", gap: 16 };
  return (
    <div style={{ maxWidth: 1100, margin: "0 auto", padding: "24px 16px", color: "#fff" }}>
      <h1 style={{ fontSize: 28, fontWeight: 800, margin: "0 0 6px" }}>🔨 Auctions</h1>
      <p style={{ color: "#a0a0b0", fontSize: 14, marginTop: 0 }}>Bid on single cards, bundles and sealed product. All auctions end at 20:30; winners pay by 18:00 the next day (PayFast or EFT).</p>
      {err && <p style={{ color: "#ef4444" }}>{err}</p>}
      {!d && !err && <p style={{ color: "#a0a0b0" }}>Loading…</p>}
      {d && (d.live.length === 0 ? <p style={{ color: "#a0a0b0" }}>No live auctions right now — check back soon!</p> : <div style={grid}>{d.live.map((a) => <Tile key={a.id} a={a} now={now} />)}</div>)}
      {d && d.ended.length > 0 && (<><h2 style={{ fontSize: 18, margin: "32px 0 12px", color: "#a0a0b0" }}>Recently ended</h2><div style={{ ...grid, opacity: 0.7 }}>{d.ended.map((a) => <Tile key={a.id} a={a} now={now} />)}</div></>)}
    </div>
  );
}
