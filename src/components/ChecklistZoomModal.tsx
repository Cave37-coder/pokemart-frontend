"use client";
// Big-card pop-up for the set Checklists / My Collection (2026-11-29, Michael: multiples + zoom "right across the
// My Collection"). One card number can have several prints (Normal, Reverse Holo, ...), so this lists a row per print
// with its own Caught toggle and owned count. Arrows / left-right keys flick through the cards, Esc / X / outside closes.
import { useEffect } from "react";
import { QuantityStepper } from "@/components/CardTile";

export interface ZoomRow {
    key: string;          // checklist key, e.g. "003/217_N"
    label: string;        // "Normal", "Reverse Holo", ...
    price: number;        // ZAR, 0 = TBC
    owned: boolean;
    qty: number;
}

export default function ChecklistZoomModal({
    name, subtitle, imageUrl, rows, onToggle, onQty, onClose, onPrev, onNext, position,
}: {
    name: string; subtitle?: string; imageUrl?: string; rows: ZoomRow[];
    onToggle: (key: string) => void; onQty: (key: string, n: number) => void;
    onClose: () => void; onPrev?: () => void; onNext?: () => void; position?: string;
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

    const nav = (label: string, aria: string, fn: (() => void) | undefined, side: "left" | "right") => (
        <button type="button" aria-label={aria} disabled={!fn} onClick={(e) => { e.stopPropagation(); fn?.(); }}
            style={{
                position: "absolute", top: "50%", [side]: 10, transform: "translateY(-50%)", width: 42, height: 42, borderRadius: "50%",
                border: "1px solid #2a2a3a", background: "rgba(18,18,26,0.9)", color: "#fff", fontSize: 22, zIndex: 2,
                cursor: fn ? "pointer" : "default", opacity: fn ? 1 : 0.25,
            } as React.CSSProperties}>{label}</button>
    );

    return (
        <div role="dialog" aria-modal="true" aria-label={name} onClick={onClose}
            style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(0,0,0,0.82)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
            <div onClick={(e) => e.stopPropagation()}
                style={{ position: "relative", background: "#1a1a24", border: "1px solid #2a2a3a", borderRadius: 12, maxWidth: 860, width: "100%", maxHeight: "94vh", overflow: "auto", display: "flex", flexWrap: "wrap", gap: 20, padding: 20 }}>
                {nav("‹", "Previous card", onPrev, "left")}
                {nav("›", "Next card", onNext, "right")}
                <button type="button" aria-label="Close" onClick={onClose}
                    style={{ position: "absolute", top: 8, right: 10, background: "transparent", border: "none", color: "#a0a0b0", fontSize: 26, cursor: "pointer", zIndex: 3, lineHeight: 1 }}>×</button>

                <div style={{ flex: "1 1 300px", display: "flex", justifyContent: "center", alignItems: "center", minWidth: 0 }}>
                    {imageUrl ? (
                        <img src={imageUrl} alt={name}
                            style={{ maxWidth: "100%", maxHeight: "78vh", objectFit: "contain", borderRadius: 10, boxShadow: "0 6px 30px rgba(0,0,0,0.6)" }} />
                    ) : (
                        <div style={{ width: 260, height: 360, background: "#12121a", borderRadius: 10, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 56 }}>🃏</div>
                    )}
                </div>

                <div style={{ flex: "1 1 260px", minWidth: 230, display: "flex", flexDirection: "column", justifyContent: "center", gap: 8, padding: "0 28px" }}>
                    {subtitle && <div style={{ fontSize: 11, color: "#ff6b35", fontWeight: 700, letterSpacing: "0.05em" }}>{subtitle}</div>}
                    <div style={{ fontSize: 22, fontWeight: 700, color: "#fff", lineHeight: 1.2, marginBottom: 4 }}>{name}</div>
                    {rows.map(r => (
                        <div key={r.key} style={{ background: "#12121a", border: `1px solid ${r.owned ? "#22c55e" : "#2a2a3a"}`, borderRadius: 8, padding: "10px 12px" }}>
                            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: r.owned ? 8 : 0 }}>
                                <div>
                                    <div style={{ fontSize: 13, fontWeight: 700, color: "#fff" }}>{r.label}</div>
                                    <div style={{ fontSize: 12, color: "#ff6b35", fontWeight: 700 }}>{r.price > 0 ? `R ${r.price.toFixed(2)}` : "TBC"}</div>
                                </div>
                                <button type="button" onClick={() => onToggle(r.key)}
                                    style={{
                                        background: r.owned ? "#16a34a" : "#ff6b35", color: "#fff", border: "none", borderRadius: 8,
                                        padding: "8px 12px", fontWeight: 700, fontSize: 13, cursor: "pointer", whiteSpace: "nowrap",
                                    }}>{r.owned ? "✓ Caught" : "Catch"}</button>
                            </div>
                            {r.owned && <QuantityStepper quantity={r.qty} onChange={(n) => onQty(r.key, n)} large />}
                        </div>
                    ))}
                    {position && <div style={{ fontSize: 11, color: "#555", marginTop: 4 }}>{position} · use ← → keys to browse</div>}
                </div>
            </div>
        </div>
    );
}
