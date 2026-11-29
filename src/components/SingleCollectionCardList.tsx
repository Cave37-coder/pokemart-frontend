"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Card } from "@/lib/api";
import CardTile, { getVariantKey, VariantKey, PokeballIcon } from "@/components/CardTile";
import CardZoomModal from "@/components/CardZoomModal";
import { useSingleCollection } from "@/lib/useSingleCollection";
import { formatPrice } from "@/lib/price";
import { getPrinting } from "@/lib/printing";

// Adapted from PokedexCardList (2026-09-29, Michael round 2: "Single
// pokemon collections must be seperate page... work off the pokedex
// structure... that selection is moved to a page, where it can be tracked
// on its own"). Same Grid/Table/Binder views and level-tier ladder as the
// Pokedex's own card list -- reusing that UX is the "work off the pokedex
// structure" part -- but wired to useSingleCollection instead of
// usePokedexCollection, which is what makes the tracking itself separate:
// ticking a card here writes to this species' OWN ChecklistEntry storage
// (card_set "DEX-{id}"), never PokedexCollectionEntry, so it has zero
// effect on the real Pokedex and vice versa.
//
// Also no tag-team pair-keying here (unlike the Pokedex's isOwned(product,
// species)) -- a Single Collection page is already scoped to exactly one
// species by definition, so "is this card checked, on THIS page" only ever
// needs the product id.
const LEVEL_TIERS: { min: number; label: string; color: string }[] = [
    { min: 100, label: "★ Complete", color: "#ff6b35" },
    { min: 75, label: "Platinum", color: "#a0a0b0" },
    { min: 50, label: "Gold", color: "#EF9F27" },
    { min: 25, label: "Silver", color: "#8FE9D0" },
    { min: 1, label: "Bronze", color: "#BA7517" },
    { min: 0, label: "Not Caught", color: "#555" },
];
function levelForPercent(pct: number) {
    return LEVEL_TIERS.find(t => pct >= t.min)!;
}

const VARIANT_LABEL: Record<string, string> = {
    N: "Normal", H: "Holo", RH: "Reverse Holo", ESH: "Energy Symbol Holo", ERH: "Energy Reverse Holo",
    "RH-PB": "Poké Ball", "RH-MB": "Master Ball", "BRH-FB": "Friend Ball", "BRH-LB": "Love Ball",
    "BRH-QB": "Quick Ball", "BRH-DB": "Dusk Ball", "BRH-R": "Special", DR: "EX/GX/V",
    AS: "ACE SPEC", MH: "Cosmos Holo", "1ST": "1st Edition", IR: "Illustration Rare",
    SIR: "Special Illustration Rare", HR: "Hyper Rare",
};

const BINDER_PAGE_SIZE = 9;

type ViewMode = "grid" | "table" | "binder";

export default function SingleCollectionCardList({ cards, speciesId }: { cards: Card[]; speciesId: number }) {
    const [viewMode, setViewMode] = useState<ViewMode>("grid");
    const [binderPage, setBinderPage] = useState(0);
    const router = useRouter();
    const { loading, loggedIn, isOwned, toggleOwned, quantityOf, setQuantity } = useSingleCollection(speciesId);
    // Index (into `cards`) of the card shown in the big pop-up, or null when it's closed.
    const [zoomIdx, setZoomIdx] = useState<number | null>(null);

    const handleToggle = (productId: number) => {
        if (!loggedIn) { router.push("/auth/login"); return; }
        toggleOwned(productId);
    };
    const handleQuantity = (productId: number, n: number) => {
        if (!loggedIn) { router.push("/auth/login"); return; }
        setQuantity(productId, n);
    };
    const zoomCard = zoomIdx !== null ? cards[zoomIdx] : null;

    const ownedCount = cards.filter(c => isOwned(c.id)).length;
    const totalCount = cards.length;
    const pct = totalCount ? Math.round((ownedCount / totalCount) * 100) : 0;
    const level = levelForPercent(pct);

    const binderPageCount = Math.max(1, Math.ceil(cards.length / BINDER_PAGE_SIZE));
    const binderSlice = cards.slice(binderPage * BINDER_PAGE_SIZE, binderPage * BINDER_PAGE_SIZE + BINDER_PAGE_SIZE);

    const modeBtn = (mode: ViewMode, label: string) => (
        <button
            onClick={() => setViewMode(mode)}
            style={{
                background: viewMode === mode ? "#ff6b35" : "#1a1a24",
                color: "#fff", border: `1px solid ${viewMode === mode ? "#ff6b35" : "#2a2a3a"}`,
                padding: "7px 14px", borderRadius: "6px", fontSize: "13px", fontWeight: 500,
                cursor: "pointer",
            }}
        >
            {label}
        </button>
    );

    return (
        <div>
            {!loading && (
                <div style={{
                    display: "flex", alignItems: "center", gap: "14px", marginBottom: "16px",
                    background: "#1a1a24", border: "1px solid #2a2a3a", borderRadius: "8px", padding: "12px 16px",
                    flexWrap: "wrap",
                }}>
                    <div style={{
                        fontSize: "11px", fontWeight: 700, color: level.color, border: `1px solid ${level.color}`,
                        padding: "3px 10px", borderRadius: "12px", letterSpacing: "0.03em", whiteSpace: "nowrap",
                    }}>
                        {level.label}
                    </div>
                    <div style={{ flex: 1, minWidth: "140px" }}>
                        <div style={{ height: "6px", borderRadius: "3px", background: "#12121a", overflow: "hidden" }}>
                            <div style={{ height: "100%", width: `${pct}%`, background: "#ff6b35", borderRadius: "3px", transition: "width 0.2s ease" }} />
                        </div>
                    </div>
                    <div style={{ fontSize: "12px", color: "#a0a0b0", whiteSpace: "nowrap" }}>
                        {ownedCount}/{totalCount} variants owned
                    </div>
                    {!loggedIn && (
                        <Link href="/auth/login" style={{ fontSize: "11px", color: "#ff6b35", textDecoration: "none", whiteSpace: "nowrap" }}>
                            Log in to track →
                        </Link>
                    )}
                </div>
            )}

            <div style={{ display: "flex", gap: "6px", marginBottom: "16px" }}>
                {modeBtn("grid", "⊞ Grid")}
                {modeBtn("table", "☰ Table")}
                {modeBtn("binder", "📖 Binder")}
            </div>

            {viewMode === "grid" && (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(155px, 1fr))", gap: "10px" }}>
                    {cards.map((card, i) => (
                        <CardTile
                            key={card.pb_id || card.id}
                            card={card}
                            forceColor
                            showPokedexToggle
                            isOwned={isOwned(card.id)}
                            onToggleOwned={() => handleToggle(card.id)}
                            quantity={quantityOf(card.id)}
                            onQuantityChange={(n) => handleQuantity(card.id, n)}
                            onZoom={() => setZoomIdx(i)}
                        />
                    ))}
                </div>
            )}

            {viewMode === "table" && (
                <div style={{ background: "#1a1a24", border: "1px solid #2a2a3a", borderRadius: "8px", overflow: "hidden" }}>
                    <div style={{ display: "grid", gridTemplateColumns: "30px 70px 1fr 90px 150px 90px 90px 70px", gap: "8px", padding: "10px 14px", fontSize: "11px", color: "#555", textTransform: "uppercase", letterSpacing: "0.04em", borderBottom: "1px solid #2a2a3a" }}>
                        <div></div><div>Set</div><div>Name</div><div>Number</div><div>Variant</div><div>Rarity</div><div>Price</div><div>Owned</div>
                    </div>
                    {cards.map((card, ci) => {
                        const vk = getVariantKey(card) as VariantKey;
                        const hasStock = card.stock > 0;
                        const owned = isOwned(card.id);
                        return (
                            <Link
                                key={card.pb_id || card.id}
                                href={`/cards/${card.id}`}
                                onClick={(e) => { e.preventDefault(); setZoomIdx(ci); }}
                                style={{
                                    display: "grid", gridTemplateColumns: "30px 70px 1fr 90px 150px 90px 90px 70px", gap: "8px",
                                    padding: "9px 14px", fontSize: "13px", color: hasStock ? "#ddd" : "#666",
                                    textDecoration: "none", borderBottom: "1px solid #12121a", alignItems: "center",
                                }}
                            >
                                <button
                                    onClick={(e) => { e.preventDefault(); e.stopPropagation(); handleToggle(card.id); }}
                                    title={owned ? "Caught! Click to remove from this collection" : "Click to mark this card caught"}
                                    style={{
                                        width: 20, height: 20, borderRadius: "50%",
                                        background: owned ? "#16a34a" : "transparent",
                                        border: `1.5px solid ${owned ? "#22c55e" : "#555"}`,
                                        display: "flex", alignItems: "center", justifyContent: "center",
                                        cursor: "pointer", padding: 0,
                                        transition: "transform 0.15s ease",
                                        transform: owned ? "scale(1.05)" : "scale(1)",
                                    }}
                                >
                                    <PokeballIcon size={12} dim={!owned} />
                                </button>
                                <div style={{ fontSize: "11px", color: "#a0a0b0" }}>{card.card_set?.code}</div>
                                <div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{card.name}</div>
                                <div style={{ fontSize: "11px", color: "#a0a0b0" }}>{card.number || card.card_number}</div>
                                <div style={{ fontSize: "11px" }}>{getPrinting(card) ? `${getPrinting(card)!.label}${/holo/i.test(card.rarity || "") ? " Holo" : ""}` : (VARIANT_LABEL[vk] || vk)}</div>
                                <div style={{ fontSize: "11px", color: "#a0a0b0" }}>{card.rarity?.replace(/_/g, " ")}</div>
                                <div style={{ fontWeight: 700, color: "#ff6b35" }}>{formatPrice(card.price)}</div>
                                <div style={{ fontWeight: 700, color: owned ? "#22c55e" : "#555" }}>{owned ? `× ${quantityOf(card.id)}` : "—"}</div>
                            </Link>
                        );
                    })}
                </div>
            )}

            {viewMode === "binder" && (
                <div>
                    <div style={{
                        display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "14px",
                        background: "#12121a", border: "1px solid #2a2a3a", borderRadius: "10px", padding: "20px",
                    }}>
                        {binderSlice.map((card, bi) => (
                            <CardTile
                                key={card.pb_id || card.id}
                                card={card}
                                forceColor
                                showPokedexToggle
                                isOwned={isOwned(card.id)}
                                onToggleOwned={() => handleToggle(card.id)}
                                quantity={quantityOf(card.id)}
                                onQuantityChange={(n) => handleQuantity(card.id, n)}
                                onZoom={() => setZoomIdx(binderPage * BINDER_PAGE_SIZE + bi)}
                            />
                        ))}
                        {Array.from({ length: Math.max(0, BINDER_PAGE_SIZE - binderSlice.length) }).map((_, i) => (
                            <div key={`empty-${i}`} style={{ border: "1px dashed #2a2a3a", borderRadius: "8px", aspectRatio: "3/4" }} />
                        ))}
                    </div>
                    {binderPageCount > 1 && (
                        <div style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: "12px", marginTop: "14px" }}>
                            <button
                                onClick={() => setBinderPage(p => Math.max(0, p - 1))}
                                disabled={binderPage === 0}
                                style={{ background: "#1a1a24", color: "#fff", border: "1px solid #2a2a3a", borderRadius: "6px", padding: "7px 14px", fontSize: "13px", cursor: binderPage === 0 ? "default" : "pointer", opacity: binderPage === 0 ? 0.4 : 1 }}
                            >prev</button>
                            <span style={{ color: "#a0a0b0", fontSize: "13px" }}>Page {binderPage + 1} of {binderPageCount}</span>
                            <button
                                onClick={() => setBinderPage(p => Math.min(binderPageCount - 1, p + 1))}
                                disabled={binderPage >= binderPageCount - 1}
                                style={{ background: "#1a1a24", color: "#fff", border: "1px solid #2a2a3a", borderRadius: "6px", padding: "7px 14px", fontSize: "13px", cursor: binderPage >= binderPageCount - 1 ? "default" : "pointer", opacity: binderPage >= binderPageCount - 1 ? 0.4 : 1 }}
                            >next</button>
                        </div>
                    )}
                </div>
            )}

            {zoomCard && zoomIdx !== null && (
                <CardZoomModal
                    card={zoomCard}
                    onClose={() => setZoomIdx(null)}
                    onPrev={zoomIdx > 0 ? () => setZoomIdx(zoomIdx - 1) : undefined}
                    onNext={zoomIdx < cards.length - 1 ? () => setZoomIdx(zoomIdx + 1) : undefined}
                    position={`${zoomIdx + 1} / ${cards.length}`}
                    isOwned={isOwned(zoomCard.id)}
                    quantity={quantityOf(zoomCard.id)}
                    onToggleOwned={() => handleToggle(zoomCard.id)}
                    onQuantityChange={(n) => handleQuantity(zoomCard.id, n)}
                />
            )}
        </div>
    );
}
