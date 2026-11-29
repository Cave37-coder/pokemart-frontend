"use client";
// Big-card pop-up for Single Collections (2026-11-29, Michael: "customers want to... zoom in on a specific card -- if
// they click on it, let it pop up bigger ... rather just a pop-up for collections as a whole"). Opens over the
// collection page (no navigation), flicks through the collection with the arrows / left-right keys, closes on
// Esc, the X or a click outside, and has the same Catch / quantity controls as the tile.
import { useEffect } from "react";
import Link from "next/link";
import { formatPrice } from "@/lib/price";
import { getPrinting } from "@/lib/printing";
import { PokeballIcon, QuantityStepper } from "@/components/CardTile";

export default function CardZoomModal({
    card, onClose, onPrev, onNext, position, isOwned, quantity, onToggleOwned, onQuantityChange,
}: {
    card: any; onClose: () => void; onPrev?: () => void; onNext?: () => void;
    position?: string;   // e.g. "3 / 41"
    isOwned: boolean; quantity: number; onToggleOwned: () => void; onQuantityChange: (n: number) => void;
}) {
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") onClose();
            else if (e.key === "ArrowLeft") onPrev?.();
            else if (e.key === "ArrowRight") onNext?.();
        };
        window.addEventListener("keydown", onKey);
        const prevOverflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = prevOverflow; };
    }, [onClose, onPrev, onNext]);

    const printing = getPrinting(card);
    const cardNum = card.number || (card.card_number != null ? String(card.card_number).padStart(3, "0") : "");
    const navBtn = (label: string, aria: string, fn?: () => void, side: "left" | "right" = "left") => (
        <button type="button" aria-label={aria} onClick={(e) => { e.stopPropagation(); fn?.(); }} disabled={!fn}
            style={{
                position: "absolute", top: "50%", [side]: 10, transform: "translateY(-50%)", width: 42, height: 42,
                borderRadius: "50%", border: "1px solid #2a2a3a", background: "rgba(18,18,26,0.9)", color: "#fff",
                fontSize: 22, cursor: fn ? "pointer" : "default", opacity: fn ? 1 : 0.25, zIndex: 2,
            } as React.CSSProperties}>{label}</button>
    );

    return (
        <div role="dialog" aria-modal="true" aria-label={card.name} onClick={onClose}
            style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(0,0,0,0.82)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
            <div onClick={(e) => e.stopPropagation()}
                style={{ position: "relative", background: "#1a1a24", border: "1px solid #2a2a3a", borderRadius: 12, maxWidth: 860, width: "100%", maxHeight: "94vh", overflow: "auto", display: "flex", flexWrap: "wrap", gap: 20, padding: 20 }}>
                {navBtn("‹", "Previous card", onPrev, "left")}
                {navBtn("›", "Next card", onNext, "right")}
                <button type="button" aria-label="Close" onClick={onClose}
                    style={{ position: "absolute", top: 8, right: 10, background: "transparent", border: "none", color: "#a0a0b0", fontSize: 26, cursor: "pointer", zIndex: 3, lineHeight: 1 }}>×</button>

                <div style={{ flex: "1 1 300px", display: "flex", justifyContent: "center", alignItems: "center", minWidth: 0 }}>
                    {card.image_url ? (
                        <img src={card.image_url} alt={card.name}
                            style={{ maxWidth: "100%", maxHeight: "78vh", objectFit: "contain", borderRadius: 10, boxShadow: "0 6px 30px rgba(0,0,0,0.6)" }} />
                    ) : (
                        <div style={{ width: 260, height: 360, background: "#12121a", borderRadius: 10, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 56 }}>🃏</div>
                    )}
                </div>

                <div style={{ flex: "1 1 240px", minWidth: 220, display: "flex", flexDirection: "column", justifyContent: "center", gap: 6, padding: "0 28px" }}>
                    <div style={{ fontSize: 11, color: "#ff6b35", fontWeight: 700, letterSpacing: "0.05em" }}>
                        {card.card_set?.name}{card.card_set?.code ? ` · ${card.card_set.code}` : ""}{cardNum ? ` · ${cardNum}` : ""}
                    </div>
                    <div style={{ fontSize: 22, fontWeight: 700, color: "#fff", lineHeight: 1.2 }}>{card.name}</div>
                    <div style={{ fontSize: 12, color: "#a0a0b0" }}>
                        {card.rarity?.replace(/_/g, " ").toUpperCase()}
                        {printing && (
                            <span title={printing.howToTell} style={{ marginLeft: 8, fontWeight: 700, color: printing.color, background: printing.bg, borderRadius: 4, padding: "1px 6px", fontSize: 10 }}>
                                {printing.label.toUpperCase()}
                            </span>
                        )}
                    </div>
                    <div style={{ fontSize: 26, fontWeight: 700, color: "#ff6b35", margin: "6px 0 2px" }}>{formatPrice(card.price)}</div>
                    <div style={{ fontSize: 12, color: card.stock > 0 ? "#22c55e" : "#777", marginBottom: 10 }}>
                        {card.stock > 0 ? `${card.stock} in stock` : "Out of stock"}
                    </div>

                    {isOwned ? (
                        <div style={{ background: "#12121a", border: "1px solid #2a2a3a", borderRadius: 8, padding: "10px 12px", marginBottom: 8 }}>
                            <div style={{ fontSize: 12, color: "#22c55e", fontWeight: 700, marginBottom: 6, display: "flex", alignItems: "center", gap: 6 }}>
                                <PokeballIcon size={14} dim={false} /> Caught!
                            </div>
                            <QuantityStepper quantity={quantity} onChange={onQuantityChange} large />
                            <div style={{ fontSize: 11, color: "#777" }}>Set the number you own of this print. Going to 0 removes it.</div>
                        </div>
                    ) : (
                        <button type="button" onClick={onToggleOwned}
                            style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, background: "#ff6b35", color: "#fff", border: "none", borderRadius: 8, padding: "11px 14px", fontWeight: 700, fontSize: 14, cursor: "pointer", marginBottom: 8 }}>
                            <PokeballIcon size={16} dim={false} /> Catch this card
                        </button>
                    )}

                    <Link href={`/cards/${card.id}`} style={{ color: "#ff6b35", fontSize: 13, textDecoration: "none" }}>View full card page →</Link>
                    {position && <div style={{ fontSize: 11, color: "#555", marginTop: 6 }}>{position} · use ← → keys to browse</div>}
                </div>
            </div>
        </div>
    );
}
