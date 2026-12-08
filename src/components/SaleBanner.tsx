"use client";
import { useEffect, useState } from "react";

// Sale events (2026-12-07): thin banner under the nav while a sale is live.
interface Sale { id: number; name: string; percent: string; banner: string; ends_at: string }
const API_URL = process.env.NEXT_PUBLIC_API_URL || "https://pokemart-api-production.up.railway.app";

export default function SaleBanner() {
  const [sale, setSale] = useState<Sale | null>(null);
  useEffect(() => {
    fetch(`${API_URL}/api/sales/active/`).then(r => (r.ok ? r.json() : null)).then(d => {
      const list: Sale[] = d?.sales || [];
      if (list.length) setSale(list.sort((a, b) => parseFloat(b.percent) - parseFloat(a.percent))[0]);
    }).catch(() => {});
  }, []);
  if (!sale) return null;
  const ends = new Date(sale.ends_at).toLocaleDateString("en-ZA", { day: "numeric", month: "short", timeZone: "Africa/Johannesburg" });
  return (
    <div style={{ background: "linear-gradient(90deg,#dc2626,#ff6b35)", color: "#fff", textAlign: "center", padding: "8px 12px", fontSize: 13, fontWeight: 700 }}>
      🔥 {sale.name}{sale.banner ? ` — ${sale.banner}` : ` — ${parseFloat(sale.percent)}% off`} · ends {ends}
    </div>
  );
}
