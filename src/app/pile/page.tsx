"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { trackBeginCheckout } from "@/lib/analytics";
import { authFetch, SessionExpiredError } from "@/lib/api";
import SalePrice from "@/components/SalePrice";

interface CartItem {
  id: number;
  quantity: number;
  subtotal: string;
  product: {
    id: number;
    name: string;
    price: string;
    sale_price?: string | null;
    sale_percent?: string | null;
    stock: number;
    image_small_url: string;
    card_set: { code: string; name: string };
    rarity: string;
    no_store_credit?: boolean;
  } | null;
}

interface Cart {
  id: number;
  subtotal: string;
  discount_percent: string;
  discount_amount: string;
  total: string;
  no_credit_total?: string;
  credit_max?: string;
  items: CartItem[];
}

export default function PilePage() {
  const [cart, setCart]       = useState<Cart | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState("");
  const [removing, setRemoving] = useState<number | null>(null);

  const fetchCart = async () => {
    const token = localStorage.getItem("access_token");
    if (!token) { setError("Please sign in to view your pile."); setLoading(false); return; }
    try {
      const res = await authFetch("/api/cart/");
      const data = await res.json();
      setCart(data);
    } catch (e) {
      if (e instanceof SessionExpiredError) {
        setError("Your session expired — please log in again.");
      } else {
        setError("Failed to load pile.");
      }
    } finally { setLoading(false); }
  };

  useEffect(() => { fetchCart(); }, []);

  const removeItem = async (itemId: number) => {
    const token = localStorage.getItem("access_token");
    if (!token) return;
    setRemoving(itemId);
    try {
      await authFetch(`/api/cart/remove/${itemId}/`, { method: "DELETE" });
      window.dispatchEvent(new Event("pile-updated"));
      fetchCart();
    } catch (e) {
      if (e instanceof SessionExpiredError) {
        setError("Your session expired — please log in again.");
      }
    } finally { setRemoving(null); }
  };

  const [fixing, setFixing] = useState(false);
  const fixPile = async () => {
    setFixing(true);
    try {
      await authFetch("/api/cart/fix-stock/", { method: "POST" });
      window.dispatchEvent(new Event("pile-updated"));
      await fetchCart();
    } catch { /* leave the warning up; the customer can still remove items one by one */ }
    finally { setFixing(false); }
  };

  const handleCheckoutClick = () => {
    if (!cart) return;
    trackBeginCheckout(
      cart.items
        .filter((i) => i.product)
        .map((i) => ({
          item_id: String(i.product!.id),
          item_name: i.product!.name,
          item_category: i.product!.card_set?.code,
          price: parseFloat(i.product!.price),
          quantity: i.quantity,
        })),
      parseFloat(cart.total)
    );
  };

  if (loading) return (
    <div style={{ maxWidth: 700, margin: "60px auto", padding: "0 1.5rem", color: "#a0a0b0", textAlign: "center" }}>
      Loading your pile...
    </div>
  );

  if (error) return (
    <div style={{ maxWidth: 600, margin: "60px auto", padding: "0 1.5rem", textAlign: "center" }}>
      <div style={{ color: "#EF4444", marginBottom: 16 }}>{error}</div>
      <Link href="/auth/login" style={{ color: "#ff6b35", textDecoration: "none" }}>Sign in</Link>
    </div>
  );

  const items = cart?.items || [];
  // Sold-out warning (2026-11-05): cards can sell to someone else while they sit in a pile.
  const short = items.filter((i) => i.product && i.product.stock < i.quantity);
  const subtotal = parseFloat(cart?.subtotal || cart?.total || "0");
  const saleSavings = items.reduce((s, i) => (i.product && i.product.sale_price ? s + (parseFloat(i.product.price) - parseFloat(i.product.sale_price)) * i.quantity : s), 0);
  const discountPercent = parseFloat(cart?.discount_percent || "0");
  const discountAmount = parseFloat(cart?.discount_amount || "0");
  const total = parseFloat(cart?.total || "0");

  return (
    <div style={{ maxWidth: 720, margin: "40px auto", padding: "0 1.5rem" }}>
      <div style={{ marginBottom: 24 }}>
        <h1 style={{ fontSize: 22, fontWeight: 700, margin: "0 0 4px", color: "#fff" }}>My Pile</h1>
        <p style={{ color: "#a0a0b0", fontSize: 14, margin: 0 }}>
          {items.length} {items.length === 1 ? "card" : "cards"}
        </p>
      </div>

      {items.length === 0 ? (
        <div style={{ background: "#1a1a24", border: "1px solid #2a2a3a", borderRadius: 12, padding: "48px 24px", textAlign: "center" }}>
          <div style={{ fontSize: 40, marginBottom: 12 }}>🃏</div>
          <div style={{ color: "#a0a0b0", marginBottom: 16 }}>Your pile is empty.</div>
          <Link href="/cards" style={{ color: "#ff6b35", textDecoration: "none", fontWeight: 600 }}>Browse cards</Link>
        </div>
      ) : (
        <>
          {short.length > 0 && (
            <div style={{ background: "#2a1414", border: "1px solid #7a2a2a", borderRadius: 10, padding: "12px 16px", marginBottom: 14 }}>
              <div style={{ color: "#f87171", fontWeight: 700, fontSize: 14, marginBottom: 4 }}>
                {short.length === 1 ? "1 card in your pile has sold out or is running low" : `${short.length} cards in your pile have sold out or are running low`}
              </div>
              <div style={{ color: "#d9a0a0", fontSize: 12, marginBottom: 10 }}>
                Cards can be bought by someone else while they wait in your pile. Checkout won&apos;t go through until this is sorted.
              </div>
              <button onClick={fixPile} disabled={fixing}
                style={{ background: "#ff6b35", color: "#fff", border: "none", borderRadius: 8, padding: "8px 16px", fontWeight: 700, cursor: "pointer", fontSize: 13 }}>
                {fixing ? "Fixing…" : "Fix my pile"}
              </button>
            </div>
          )}
          {/* ITEMS */}
          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 20 }}>
            {items.map((item) => (
              <div key={item.id} style={{
                background: "#1a1a24", border: "1px solid #2a2a3a", borderRadius: 10,
                padding: "12px 16px", display: "flex", gap: 12, alignItems: "center",
              }}>
                {!item.product ? (
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600, color: "#a0a0b0", fontSize: 14, marginBottom: 2 }}>
                      This card is no longer available
                    </div>
                    <div style={{ fontSize: 11, color: "#555" }}>
                      It was removed from our catalog. Please remove it from your pile.
                    </div>
                  </div>
                ) : (
                  <>
                    {item.product.image_small_url && (
                      <img src={item.product.image_small_url} alt={item.product.name}
                        style={{ width: 50, height: 70, objectFit: "cover", borderRadius: 4, flexShrink: 0 }} />
                    )}
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 600, color: "#fff", fontSize: 14, marginBottom: 2 }}>{item.product.name}</div>
                      <div style={{ fontSize: 11, color: "#555", marginBottom: 4 }}>
                        {item.product.card_set?.name} · {item.product.rarity?.replace(/_/g, " ").toUpperCase()}
                      </div>
                      <div style={{ fontSize: 11, color: "#a0a0b0" }}>
                        Qty: {item.quantity} × {item.product.sale_price ? <SalePrice price={item.product.price} salePrice={item.product.sale_price} salePercent={item.product.sale_percent} size={11} inline /> : `R ${parseFloat(item.product.price).toFixed(2)}`}
                      </div>
                      {item.product.no_store_credit && (
                        <div style={{ marginTop: 4, fontSize: 11, fontWeight: 700, color: "#fbbf24" }}
                          title="High-value card: store credit can't be used to pay for it.">
                          🚫 Not available for store credit
                        </div>
                      )}
                      {item.product.stock < item.quantity && (
                        <div style={{ marginTop: 4, fontSize: 11, fontWeight: 700, color: "#f87171" }}>
                          {item.product.stock <= 0 ? "⚠ Sold out" : `⚠ Only ${item.product.stock} left (you have ${item.quantity})`}
                        </div>
                      )}
                    </div>
                  </>
                )}
                <div style={{ textAlign: "right", flexShrink: 0 }}>
                  <div style={{ fontWeight: 700, color: "#ff6b35", fontSize: 15, marginBottom: 6 }}>
                    R {parseFloat(item.subtotal).toFixed(2)}
                  </div>
                  {/* 2026-09-18, Michael: Remove now takes off ONE card per
                      click, not the whole line -- see CartRemoveView. Label
                      says "Remove 1" whenever there's more than one, so it's
                      obvious a double-click won't wipe out the full stack. */}
                  <button onClick={() => removeItem(item.id)} disabled={removing === item.id}
                    style={{ background: "transparent", border: "1px solid #2a2a3a", color: "#555", borderRadius: 6, padding: "3px 10px", fontSize: 11, cursor: "pointer" }}>
                    {removing === item.id ? "..." : item.quantity > 1 ? "Remove 1" : "Remove"}
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* SUMMARY + CHECKOUT BUTTON */}
          <div style={{ background: "#1a1a24", border: "1px solid #2a2a3a", borderRadius: 12, padding: 20 }}>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
              <span style={{ color: "#a0a0b0" }}>Subtotal ({items.length} cards)</span>
              <span style={{ fontWeight: 700, color: "#fff", fontSize: 16 }}>R {subtotal.toFixed(2)}</span>
            </div>
            {saleSavings > 0.004 && (
              <div style={{ display: "flex", justifyContent: "space-between", margin: "6px 0", fontSize: 13, color: "#f87171", fontWeight: 700 }}>
                <span>🔥 You&apos;re saving with our sale prices</span><span>R {saleSavings.toFixed(2)}</span>
              </div>
            )}
            {discountAmount > 0 && (
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                <span style={{ color: "#10B981" }}>🤝 Community discount ({discountPercent.toFixed(0)}%)</span>
                <span style={{ fontWeight: 700, color: "#10B981", fontSize: 14 }}>-R {discountAmount.toFixed(2)}</span>
              </div>
            )}
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 16, fontSize: 12, color: "#555" }}>
              <span>Shipping calculated at checkout</span>
            </div>

            <Link href="/checkout" onClick={handleCheckoutClick} style={{
              display: "block", width: "100%", background: "#ff6b35", color: "#fff",
              border: "none", borderRadius: 8, padding: "14px", fontSize: 15,
              fontWeight: 700, cursor: "pointer", textAlign: "center", textDecoration: "none",
              boxSizing: "border-box",
            }}>
              Proceed to Checkout — R {total.toFixed(2)}
            </Link>

            <div style={{ textAlign: "center", marginTop: 10, fontSize: 11, color: "#555" }}>
              Secure payment via PayFast · Collection available
            </div>
          </div>
        </>
      )}
    </div>
  );
}
