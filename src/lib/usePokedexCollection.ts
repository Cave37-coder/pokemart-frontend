"use client";
import { useState, useEffect, useCallback } from "react";
import { authFetch } from "@/lib/api";
import type { Card } from "@/lib/api";

// Michael, 2026-08-02: "I want to be able to select the card or Variant of
// Card, add to a separate PokeDex collection, not tie in into Checklist,
// that was the one issue I had with pkmn.gg version." This hook is the
// single client-side gateway to that separate collection -- talks only to
// /api/pokedex/toggle/ and /api/pokedex/my-collection/, never touches
// anything Checklist-related. Used independently by both /pokedex (grid,
// needs caughtNumbers + speciesCollected for the progress bar) and
// /pokedex/[id] (card list, needs isOwned + toggleOwned for the per-card
// "owned" checkbox) -- each page mounts its own copy, no shared global
// state needed since they're never on screen at the same time.
//
// Michael, 2026-08-04, FINAL model (supersedes the brief "owning a
// tag-team card credits both species" version from earlier the same day):
// "if you select a card on a page for a pokemon, that selection must be
// for that pokemon only, not bleed into the other pokemon on the tag team
// card." A tag-team card's ownership is therefore tracked per (product,
// species) PAIR, not per product alone -- the same physical card can be
// "caught" for Pheromosa without being caught for Buzzwole, and vice versa.
// That's why ownership below is a Set of "productId:pokedexNumber" keys
// instead of a flat Set<productId>.

function pairKey(productId: number, pokedexNumber: number) {
    return `${productId}:${pokedexNumber}`;
}

interface MyCollectionResponse {
    owned_pairs?: [number, number][];
    owned_quantities?: Record<string, number>;
    caught_pokedex_numbers?: number[];
    species_collected?: number;
    caught_card_images?: Record<string, string>;
    collection_value?: string;
    top_valued?: Card[];
    recently_added?: Card[];
}

export interface PokedexCollection {
    loading: boolean;
    loggedIn: boolean;
    caughtNumbers: Set<number>;
    speciesCollected: number;
    // pokedex number -> image_url of the highest-value card owned for that
    // species, so the grid can show real card art (in colour) instead of the
    // generic sprite for anything you actually own.
    caughtCardImages: Record<number, string>;
    collectionValue: number;
    topValued: Card[];
    recentlyAdded: Card[];
    // Is this exact card owned FOR this exact species? Always pass the
    // species number of the page you're viewing -- for a tag-team card
    // that's the only thing that disambiguates which of its two possible
    // "caught" states you're asking about.
    isOwned: (productId: number, pokedexNumber: number) => boolean;
    // Optimistically flips ownership locally (for this product+species pair
    // only), then confirms with the server; reverts silently on failure.
    // Returns false immediately (without calling the API) if the customer
    // isn't logged in, so callers know to redirect to /auth/login instead.
    toggleOwned: (productId: number, pokedexNumber: number) => boolean;
    // 2026-11-29: how many of this exact print the customer owns for this species (0 = not caught) and a setter
    // (0 un-catches, 1+ catches). Per print, no gross total. Setter returns false when not logged in.
    quantityOf: (productId: number, pokedexNumber: number) => number;
    setQuantity: (productId: number, pokedexNumber: number, qty: number) => boolean;
}

export function usePokedexCollection(enabled: boolean = true): PokedexCollection {
    const [loading, setLoading] = useState(enabled);
    const [loggedIn, setLoggedIn] = useState(false);
    const [caughtNumbers, setCaughtNumbers] = useState<Set<number>>(new Set());
    const [ownedPairs, setOwnedPairs] = useState<Set<string>>(new Set());
    const [quantities, setQuantities] = useState<Record<string, number>>({});
    const [speciesCollected, setSpeciesCollected] = useState(0);
    const [caughtCardImages, setCaughtCardImages] = useState<Record<number, string>>({});
    const [collectionValue, setCollectionValue] = useState(0);
    const [topValued, setTopValued] = useState<Card[]>([]);
    const [recentlyAdded, setRecentlyAdded] = useState<Card[]>([]);

    useEffect(() => {
        // Callers viewing someone ELSE's collection (e.g. a friend's public
        // profile via PokedexGrid's `external` prop) pass enabled=false so
        // this hook never fires its own /api/pokedex/my-collection/ fetch --
        // that endpoint only ever returns the LOGGED-IN user's own data, so
        // calling it while rendering another person's grid would be both
        // wasted and wrong. Still called unconditionally (rules of hooks),
        // just a no-op when disabled.
        if (!enabled) {
            setLoading(false);
            return;
        }
        const token = typeof window !== "undefined" ? localStorage.getItem("access_token") : null;
        if (!token) {
            setLoading(false);
            setLoggedIn(false);
            return;
        }
        setLoggedIn(true);

        const load = () => {
            // Michael, 2026-08-04: caught a real bug via a live reproduction --
            // toggling a card owned on one page, then navigating (browser back
            // or a plain link) to /pokedex, could show a STALE snapshot of who's
            // "caught" because the browser's back/forward cache (bfcache)
            // restores the page from memory without re-running this effect, and
            // a normal fetch() can also be served from the HTTP cache. Both are
            // killed here: cache: "no-store" stops the HTTP-level staleness, and
            // the pageshow listener below re-fetches whenever a page is
            // restored from bfcache (event.persisted === true) instead of
            // silently showing whatever was in memory before the last toggle.
            authFetch("/api/pokedex/my-collection/", { cache: "no-store" })
                .then(res => (res.ok ? (res.json() as Promise<MyCollectionResponse>) : null))
                .then(data => {
                    if (!data) return;
                    setOwnedPairs(new Set((data.owned_pairs || []).map(([pid, pn]) => pairKey(pid, pn))));
                    setQuantities(data.owned_quantities || {});
                    setCaughtNumbers(new Set(data.caught_pokedex_numbers || []));
                    setSpeciesCollected(data.species_collected || 0);
                    const images: Record<number, string> = {};
                    Object.entries(data.caught_card_images || {}).forEach(([pn, url]) => { images[Number(pn)] = url; });
                    setCaughtCardImages(images);
                    setCollectionValue(parseFloat(data.collection_value || "0") || 0);
                    setTopValued(data.top_valued || []);
                    setRecentlyAdded(data.recently_added || []);
                })
                .catch(() => {})
                .finally(() => setLoading(false));
        };

        load();

        const onPageShow = (e: PageTransitionEvent) => {
            if (e.persisted) load();
        };
        window.addEventListener("pageshow", onPageShow);
        return () => window.removeEventListener("pageshow", onPageShow);
    }, [enabled]);

    const isOwned = useCallback((productId: number, pokedexNumber: number): boolean => {
        return ownedPairs.has(pairKey(productId, pokedexNumber));
    }, [ownedPairs]);

    const toggleOwned = useCallback((productId: number, pokedexNumber: number): boolean => {
        const token = typeof window !== "undefined" ? localStorage.getItem("access_token") : null;
        if (!token) return false;

        const key = pairKey(productId, pokedexNumber);
        let wasOwned = false;
        // Catching starts at 1, un-catching clears the count (the server does the same).
        setQuantities(prev => { const n = { ...prev }; delete n[key]; return n; });
        setOwnedPairs(prev => {
            wasOwned = prev.has(key);
            const next = new Set(prev);
            if (wasOwned) next.delete(key); else next.add(key);
            return next;
        });

        authFetch("/api/pokedex/toggle/", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ product_id: productId, pokedex_number: pokedexNumber }),
        })
            .then(res => (res.ok ? res.json() : Promise.reject()))
            .catch(() => {
                // Genuinely failed to save -- flip back to what's actually on the account.
                setOwnedPairs(prev => {
                    const next = new Set(prev);
                    if (wasOwned) next.add(key); else next.delete(key);
                    return next;
                });
            });

        return true;
    }, []);

    const quantityOf = useCallback((productId: number, pokedexNumber: number): number => {
        const key = pairKey(productId, pokedexNumber);
        if (!ownedPairs.has(key)) return 0;
        return quantities[key] || 1;
    }, [ownedPairs, quantities]);

    const setQuantity = useCallback((productId: number, pokedexNumber: number, qty: number): boolean => {
        const token = typeof window !== "undefined" ? localStorage.getItem("access_token") : null;
        if (!token) return false;
        const key = pairKey(productId, pokedexNumber);
        const n = Math.max(0, Math.min(999, Math.floor(qty)));
        const prevOwned = ownedPairs.has(key);
        const prevQty = quantities[key] || (prevOwned ? 1 : 0);
        const apply = (c: number) => {
            setOwnedPairs(prev => { const next = new Set(prev); if (c > 0) next.add(key); else next.delete(key); return next; });
            setQuantities(prev => { const next = { ...prev }; if (c > 0) next[key] = c; else delete next[key]; return next; });
        };
        apply(n);
        authFetch("/api/pokedex/quantity/", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ product_id: productId, pokedex_number: pokedexNumber, quantity: n }),
        })
            .then(res => (res.ok ? res.json() : Promise.reject()))
            .catch(() => apply(prevQty));   // couldn't save: back to what's on the account
        return true;
    }, [ownedPairs, quantities]);

    return {
        loading, loggedIn, caughtNumbers, speciesCollected, caughtCardImages,
        collectionValue, topValued, recentlyAdded, isOwned, toggleOwned, quantityOf, setQuantity,
    };
}
