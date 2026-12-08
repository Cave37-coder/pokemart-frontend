"use client";
import { formatPrice } from "@/lib/price";

// Sale events (2026-12-07): shows the sale price big, the regular price struck through, and a -X% badge.
// Falls back to the normal price when the item isn't on sale.
export default function SalePrice({
  price, salePrice, salePercent, size = 14, color = "#ff6b35", inline = false, prefix = "R",
}: {
  price: string | number | null | undefined; salePrice?: string | null; salePercent?: string | null;
  size?: number; color?: string; inline?: boolean; prefix?: string;
}) {
  const on = salePrice !== null && salePrice !== undefined && salePrice !== "";
  if (!on) {
    return <span style={{ fontWeight: 700, color, fontSize: size }}>{formatPrice(price)}</span>;
  }
  const reg = parseFloat(String(price)).toFixed(2);
  return (
    <span style={{ display: inline ? "inline-flex" : "flex", flexWrap: "wrap", alignItems: "baseline", gap: 6 }}>
      <span style={{ fontWeight: 800, color: "#4ade80", fontSize: size }}>R {parseFloat(salePrice!).toFixed(2)}</span>
      <span style={{ textDecoration: "line-through", color: "#777", fontSize: Math.max(size - 3, 10) }}>R {reg}</span>
      {salePercent && (
        <span style={{ background: "#dc2626", color: "#fff", fontWeight: 800, fontSize: Math.max(size - 5, 9), borderRadius: 4, padding: "1px 5px" }}>
          -{salePercent}%
        </span>
      )}
    </span>
  );
}
