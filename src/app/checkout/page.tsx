"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { trackAddShippingInfo } from "@/lib/analytics";
import BackButton from "@/components/BackButton";
import { EFT_DETAILS } from "@/lib/bankingDetails";
import LockerPicker from "@/components/LockerPicker";
import { PrepTimeCheckout } from "@/components/PrepTimeNotice";
import CollectionDatePicker, { CollectionChoice } from "@/components/CollectionDatePicker";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "https://pokemart-api-production.up.railway.app";

const DELIVERY_OPTIONS = [
  { id: "collection",        label: "Collection",                          price: 0,   desc: "Collect from Birchleigh North, Kempton Park. Mon-Fri 18:15-20:30 | Sat-Sun 10:00-16:00. Pick your collection day below.", courier: false },
  { id: "pudo_locker",       label: "Pudo — Locker to Locker",            price: 75,  desc: "1-4 business days. Delivered to your nearest Pudo locker.", courier: true },
  { id: "pudo_kiosk",        label: "Pudo — Locker to Kiosk",             price: 85,  desc: "1-4 business days. Collect from your nearest Pudo kiosk.", courier: true },
  // Medium/Tins removed 2026-10-28 per Michael -- parcel size is decided by us from the card count, not chosen by the customer.
  { id: "pudo_door",         label: "Pudo — Locker to Door",              price: 105, desc: "2-4 business days. Delivered to your door.", courier: true },
  // Postnet removed 2026-09-18 per Michael -- no longer offered at checkout.
];

const COLLECTION_PAYMENT = [
  { id: "coc",     label: "Cash on Collection (COC)", desc: "Pay cash when you collect your order." },
  { id: "eft",     label: "EFT / Bank Transfer",      desc: "Pay into our bank account before collecting. Order processed once payment reflects." },
  { id: "payfast", label: "PayFast",                  desc: "Pay securely by card, instant EFT or SnapScan via PayFast." },
];

const COURIER_PAYMENT = [
  { id: "eft",     label: "EFT / Bank Transfer", desc: "Pay into our bank account. Order dispatched once payment reflects." },
  { id: "payfast", label: "PayFast",             desc: "Pay securely by card, instant EFT or SnapScan via PayFast." },
];

interface Profile {
  first_name: string; last_name: string; email: string; phone_number: string;
  delivery_preference: string;
  address_line1: string; address_line2: string; address_city: string;
  address_province: string; address_postal_code: string;
  pudo_locker_name: string; pudo_locker_address: string; pudo_locker_code: string;
}

interface CartItem {
  id: number; quantity: number; subtotal: string;
  product: { id: number; name: string; price: string; sale_price?: string | null; sale_percent?: string | null; image_small_url: string; card_set: { code: string; name: string }; no_store_credit?: boolean } | null;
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

export default function CheckoutPage() {
  const router = useRouter();
  const [cart, setCart]         = useState<Cart | null>(null);
  const [shipping, setShipping] = useState("collection");
  const [payment, setPayment]   = useState("coc");
  const [note, setNote]         = useState("");
  const [loading, setLoading]   = useState(true);
  const [placing, setPlacing]   = useState(false);
  const [error, setError]       = useState("");
  const [stockIssue, setStockIssue] = useState(false);
  // Store credit (2026-10-27): balance from /api/auth/profile/; "use" is on by default when there is some.
  const [creditBalance, setCreditBalance] = useState(0);
  // Delivery prices come from the server (parcel size is decided by card count -- see orders/shipping.py).
  const [quote, setQuote] = useState<{ cards: number; size: string; up_to_cards: number; prices: Record<string, string> } | null>(null);
  const [useCredit, setUseCredit] = useState(true);
  // Coupon (2026-12-07): validated against the server; the server re-checks at checkout.
  const [randPerBuck, setRandPerBuck] = useState(0); // Bulk Bucks: 0 = off / unknown
  useEffect(() => {
    const t = localStorage.getItem("access_token");
    if (!t) return;
    fetch(`${API_URL}/api/loyalty/`, { headers: { Authorization: `Bearer ${t}` } })
      .then(r => (r.ok ? r.json() : null)).then(d => { if (d && d.enabled) setRandPerBuck(parseFloat(d.rand_per_buck) || 0); }).catch(() => {});
  }, []);
  const [couponInput, setCouponInput] = useState("");
  const [coupon, setCoupon] = useState<{ code: string; amount: number; beats: boolean; message: string } | null>(null);
  const [couponMsg, setCouponMsg] = useState("");
  const [couponBusy, setCouponBusy] = useState(false);
  const applyCoupon = async () => {
    const token = localStorage.getItem("access_token");
    if (!couponInput.trim() || !token) return;
    setCouponBusy(true); setCouponMsg("");
    try {
      const res = await fetch(`${API_URL}/api/coupons/validate/`, {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ code: couponInput }),
      });
      const d = await res.json();
      if (d.valid) { setCoupon({ code: d.code, amount: parseFloat(d.amount || "0"), beats: !!d.beats_community, message: d.message }); setCouponMsg(d.message); }
      else { setCoupon(null); setCouponMsg(d.error || "That code is not valid."); }
    } catch { setCouponMsg("Could not check the code — try again."); }
    setCouponBusy(false);
  };
  // Collection day or No Rush (2026-10-30, see CollectionDatePicker).
  const [collection, setCollection] = useState<CollectionChoice>({ date: "", noRush: false });
  const [delivery, setDelivery] = useState({
    first_name: "", last_name: "", email: "", phone: "",
    address_line1: "", address_line2: "", city: "", province: "", postal_code: "",
    pudo_locker_name: "", pudo_locker_address: "", pudo_locker_code: "",
  });

  useEffect(() => {
    const token = localStorage.getItem("access_token");
    if (!token) { router.push("/auth/login"); return; }
    Promise.all([
      fetch(`${API_URL}/api/cart/`, { headers: { Authorization: `Bearer ${token}` } }).then(r => r.json()),
      fetch(`${API_URL}/api/auth/profile/`, { headers: { Authorization: `Bearer ${token}` } }).then(r => r.json()),
      fetch(`${API_URL}/api/shipping-quote/`, { headers: { Authorization: `Bearer ${token}` } }).then(r => r.ok ? r.json() : null).catch(() => null),
    ]).then(([cartData, profileData, quoteData]) => {
      setCart(cartData);
      if (quoteData && quoteData.prices) setQuote(quoteData);
      setCreditBalance(parseFloat(profileData.store_credit_balance || "0") || 0);
      setDelivery({
        first_name:          profileData.first_name || "",
        last_name:           profileData.last_name  || "",
        email:               profileData.email      || "",
        phone:               profileData.phone_number || "",
        address_line1:       profileData.address_line1 || "",
        address_line2:       profileData.address_line2 || "",
        city:                profileData.address_city || "",
        province:            profileData.address_province || "",
        postal_code:         profileData.address_postal_code || "",
        pudo_locker_name:    profileData.pudo_locker_name || "",
        pudo_locker_address: profileData.pudo_locker_address || "",
        pudo_locker_code:    profileData.pudo_locker_code || "",
      });
      setLoading(false);
    }).catch(() => { setError("Failed to load checkout data."); setLoading(false); });
  }, []);

  const selectedDelivery = DELIVERY_OPTIONS.find(d => d.id === shipping)!;
  const isCourier        = selectedDelivery?.courier ?? false;
  const paymentOptions   = isCourier ? COURIER_PAYMENT : COLLECTION_PAYMENT;

  // Reset payment to valid option when delivery changes
  useEffect(() => {
    if (isCourier && payment === "coc") setPayment("eft");
    if (!isCourier && !["coc","eft","payfast"].includes(payment)) setPayment("coc");
  }, [isCourier]);

  const priceOf = (opt: { id: string; price: number }) => {
    const q = quote?.prices?.[opt.id];
    return q !== undefined && !isNaN(parseFloat(q)) ? parseFloat(q) : opt.price;
  };
  const shippingCost     = selectedDelivery ? priceOf(selectedDelivery) : 0;
  const cartSubtotal     = parseFloat(cart?.subtotal || cart?.total || "0");
  const saleSavings      = (cart?.items || []).reduce((s, i) => (i.product && i.product.sale_price ? s + (parseFloat(i.product.price) - parseFloat(i.product.sale_price)) * i.quantity : s), 0);
  const couponWins       = !!(coupon && coupon.beats && coupon.amount > 0);
  const couponAmount     = couponWins ? coupon!.amount : 0;
  const discountPercent  = couponWins ? 0 : parseFloat(cart?.discount_percent || "0");
  const discountAmount   = couponWins ? 0 : parseFloat(cart?.discount_amount || "0");
  const cartTotal         = couponWins ? Math.max(cartSubtotal - couponAmount, 0) : parseFloat(cart?.total || "0"); // post-discount
  const orderTotal        = cartTotal + shippingCost;
  // Cards flagged "no store credit" can't be paid with credit: it only covers the rest (shipping included).
  const noCreditTotal     = parseFloat(cart?.no_credit_total || "0") || 0;
  const creditCap         = Math.max(orderTotal - noCreditTotal, 0);
  const creditApplied     = useCredit ? Math.min(creditBalance, creditCap) : 0;
  const amountDue         = Math.max(orderTotal - creditApplied, 0);
  const fullyCredit       = creditApplied > 0 && amountDue < 0.005;
  const items        = (cart?.items || []).filter(
    (item): item is CartItem & { product: NonNullable<CartItem["product"]> } => item.product !== null
  );
  const hasUnavailableItems = (cart?.items?.length || 0) > items.length;

  const needsAddress  = ["pudo_door"].includes(shipping);
  const needsLocker   = ["pudo_locker","pudo_kiosk","pudo_medium"].includes(shipping);

  const inp = (style?: React.CSSProperties): React.CSSProperties => ({
    width: "100%", background: "#12121a", border: "1px solid #2a2a3a",
    borderRadius: 8, padding: "9px 12px", color: "#fff", fontSize: 13,
    boxSizing: "border-box", ...style,
  });

  const card = (style?: React.CSSProperties): React.CSSProperties => ({
    background: "#1a1a24", border: "1px solid #2a2a3a", borderRadius: 12, padding: 20, ...style,
  });

  const placeOrder = async () => {
    const token = localStorage.getItem("access_token");
    if (!token) return;
    if (!isCourier && !collection.date && !collection.noRush) {
      setError("Please choose a collection day, or tick No Rush.");
      return;
    }
    setPlacing(true);
    setError("");
    setStockIssue(false);

    trackAddShippingInfo(
      items.map((item) => ({
        item_id: String(item.product.id),
        item_name: item.product.name,
        item_category: item.product.card_set?.code,
        price: parseFloat(item.product.price),
        quantity: item.quantity,
      })),
      orderTotal,
      selectedDelivery?.label || shipping
    );

    try {
      const orderRes = await fetch(`${API_URL}/api/checkout/`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          delivery_method:     isCourier ? "courier" : "collection",
          address_line1:       delivery.address_line1,
          address_line2:       delivery.address_line2,
          city:                delivery.city,
          province:            delivery.province,
          postal_code:         delivery.postal_code,
          customer_note:       note,
          shipping_method:     shipping,
          shipping_cost:       shippingCost,
          payment_method:      payment,
          use_store_credit:    creditApplied > 0,
          coupon_code:         coupon ? coupon.code : "",
          pudo_locker_name:    delivery.pudo_locker_name,
          pudo_locker_address: delivery.pudo_locker_address,
          pudo_locker_code:    delivery.pudo_locker_code,
          collection_date:     !isCourier && !collection.noRush ? collection.date : "",
          no_rush:             !isCourier && collection.noRush,
        }),
      });
      if (!orderRes.ok) {
        const err = await orderRes.json();
        if (Array.isArray(err.stock_issues) && err.stock_issues.length) setStockIssue(true);
        throw new Error(err.error || "Failed to create order");
      }
      const order = await orderRes.json();

      // Save profile details
      await fetch(`${API_URL}/api/auth/profile/`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          first_name: delivery.first_name, last_name: delivery.last_name,
          phone_number: delivery.phone, address_line1: delivery.address_line1,
          address_line2: delivery.address_line2, address_city: delivery.city,
          address_province: delivery.province, address_postal_code: delivery.postal_code,
          pudo_locker_name: delivery.pudo_locker_name, pudo_locker_address: delivery.pudo_locker_address,
          pudo_locker_code: delivery.pudo_locker_code,
          delivery_preference: isCourier ? "pudo" : "collection",
        }),
      });

      window.dispatchEvent(new Event("pile-updated"));

      if (order.payment_method === "credit") { router.push(`/orders/${order.id}?payment=credit`); return; }
      if (payment === "coc") { router.push(`/orders/${order.id}?payment=collection`); return; }
      if (payment === "eft") { router.push(`/orders/${order.id}?payment=eft`); return; }

      // PayFast
      const pfRes = await fetch(`${API_URL}/api/payments/initiate/`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ order_id: order.id }),
      });
      if (!pfRes.ok) {
        const pfErr = await pfRes.json().catch(() => ({}));
        throw new Error(pfErr.error || "Failed to initiate PayFast payment");
      }
      const pfData = await pfRes.json();
      window.location.href = pfData.redirect_url;
    } catch (e: any) {
      setError(e.message || "Something went wrong");
      setPlacing(false);
    }
  };

  if (loading) return <div style={{ maxWidth:800, margin:"60px auto", padding:"0 1.5rem", color:"#a0a0b0", textAlign:"center" }}>Loading checkout...</div>;
  if (items.length === 0) return (
    <div style={{ maxWidth:600, margin:"60px auto", padding:"0 1.5rem", textAlign:"center" }}>
      <div style={{ color:"#a0a0b0", marginBottom:16 }}>Your pile is empty.</div>
      <Link href="/cards" style={{ color:"#ff6b35", textDecoration:"none", fontWeight:600 }}>Browse cards</Link>
    </div>
  );

  const btnLabel = () => {
    if (placing) return "Processing...";
    if (fullyCredit) return `Place Order — paid with store credit`;
    if (payment === "coc") return `Place Order (COC) — R ${amountDue.toFixed(2)}`;
    if (payment === "eft") return `Place Order (EFT) — R ${amountDue.toFixed(2)}`;
    return `Pay with PayFast — R ${amountDue.toFixed(2)}`;
  };

  const btnNote = () => {
    if (fullyCredit) return `R ${creditApplied.toFixed(2)} comes off your store credit — nothing else to pay`;
    if (payment === "coc") return "Pay cash when you collect at Birchleigh North";
    if (payment === "eft") return "Order held until EFT payment reflects in our account";
    return "You'll be redirected to PayFast to complete payment securely";
  };

  return (
    <div style={{ maxWidth:900, margin:"32px auto", padding:"0 1.5rem" }}>
      <h1 style={{ fontSize:22, fontWeight:700, color:"#fff", marginBottom:24 }}>Checkout</h1>
      {hasUnavailableItems && (
        <div style={{ background:"#2a1f14", border:"1px solid #6b4a1f", color:"#f0b968", borderRadius:8, padding:"10px 14px", marginBottom:16, fontSize:13 }}>
          One or more cards in your pile are no longer available and have been left out of this order. You can remove them from your pile afterwards.
        </div>
      )}
      <div style={{ display:"grid", gridTemplateColumns:"1fr 340px", gap:24, alignItems:"start" }}>

        {/* LEFT */}
        <div style={{ display:"flex", flexDirection:"column", gap:16 }}>

          {/* Contact */}
          <div style={card()}>
            <h2 style={{ fontSize:15, fontWeight:700, color:"#fff", margin:"0 0 14px" }}>Contact details</h2>
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:10 }}>
              {([["First name","first_name","Ash"],["Last name","last_name","Ketchum"],["Email","email","ash@pokemon.com"],["Phone","phone","074 000 0000"]] as [string,string,string][]).map(([lbl,key,ph]) => (
                <div key={key}>
                  <label style={{ fontSize:11, color:"#a0a0b0", display:"block", marginBottom:4 }}>{lbl}</label>
                  <input style={inp()} value={(delivery as any)[key]} onChange={e => setDelivery(d => ({...d,[key]:e.target.value}))} placeholder={ph} type={key==="email"?"email":"text"} />
                </div>
              ))}
            </div>
          </div>

          {/* Delivery method */}
          <div style={card()}>
            <h2 style={{ fontSize:15, fontWeight:700, color:"#fff", margin:"0 0 14px" }}>Delivery method</h2>
            {quote && quote.cards > 0 && (
              <p style={{ fontSize:11, color:"#a0a0b0", margin:"-6px 0 12px", lineHeight:1.5 }}>
                Your {quote.cards} card{quote.cards===1?"":"s"} will ship in a Pudo <strong style={{ color:"#fff" }}>{quote.size}</strong> parcel (up to {quote.up_to_cards} cards) — we choose the right parcel size for your order, and the delivery prices below already include it.
              </p>
            )}
            <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
              {DELIVERY_OPTIONS.map(opt => (
                <button key={opt.id} onClick={() => setShipping(opt.id)} style={{
                  background: shipping===opt.id ? "#ff6b3515" : "#12121a",
                  border:`1px solid ${shipping===opt.id?"#ff6b35":"#2a2a3a"}`,
                  borderRadius:8, padding:"12px 14px", cursor:"pointer",
                  display:"flex", justifyContent:"space-between", alignItems:"flex-start", textAlign:"left",
                }}>
                  <div>
                    <div style={{ fontWeight:600, color:shipping===opt.id?"#ff6b35":"#fff", fontSize:13, marginBottom:2 }}>{opt.label}</div>
                    <div style={{ fontSize:11, color:"#a0a0b0", lineHeight:1.5, maxWidth:320 }}>{opt.desc}</div>
                  </div>
                  <div style={{ fontWeight:700, color:shipping===opt.id?"#ff6b35":"#a0a0b0", fontSize:14, marginLeft:12, flexShrink:0 }}>
                    {priceOf(opt)===0?"FREE":`R ${priceOf(opt)}`}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Collection day (2026-10-30) */}
          {!isCourier && (
            <div style={card()}>
              <h2 style={{ fontSize:15, fontWeight:700, color:"#fff", margin:"0 0 6px" }}>Collection day</h2>
              <p style={{ fontSize:12, color:"#a0a0b0", margin:"0 0 14px" }}>
                Choose the day you&apos;d like to collect. We&apos;ll have your order ready for that day.
              </p>
              <CollectionDatePicker value={collection} onChange={setCollection} />
            </div>
          )}

          {/* Pudo locker details */}
          {needsLocker && (
            <div style={card()}>
              <h2 style={{ fontSize:15, fontWeight:700, color:"#fff", margin:"0 0 6px" }}>Pudo locker / kiosk details</h2>
              <p style={{ fontSize:12, color:"#a0a0b0", margin:"0 0 14px" }}>
                Find your nearest location at <a href="https://www.pudo.co.za/find-a-locker" target="_blank" rel="noreferrer" style={{ color:"#ff6b35" }}>pudo.co.za</a>
              </p>
              <LockerPicker
                value={{ name: delivery.pudo_locker_name, address: delivery.pudo_locker_address, code: delivery.pudo_locker_code }}
                onChange={v => setDelivery(d => ({ ...d, pudo_locker_name: v.name, pudo_locker_address: v.address, pudo_locker_code: v.code }))}
                inputStyle={inp()}
              />
            </div>
          )}

          {/* Door delivery address */}
          {needsAddress && (
            <div style={card()}>
              <h2 style={{ fontSize:15, fontWeight:700, color:"#fff", margin:"0 0 14px" }}>Delivery address</h2>
              <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
                <div>
                  <label style={{ fontSize:11, color:"#a0a0b0", display:"block", marginBottom:4 }}>Address line 1</label>
                  <input style={inp()} value={delivery.address_line1} onChange={e=>setDelivery(d=>({...d,address_line1:e.target.value}))} placeholder="4 Heliose Street" />
                </div>
                <div>
                  <label style={{ fontSize:11, color:"#a0a0b0", display:"block", marginBottom:4 }}>Address line 2 (optional)</label>
                  <input style={inp()} value={delivery.address_line2} onChange={e=>setDelivery(d=>({...d,address_line2:e.target.value}))} placeholder="Complex / Unit" />
                </div>
                <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr 120px", gap:10 }}>
                  <div>
                    <label style={{ fontSize:11, color:"#a0a0b0", display:"block", marginBottom:4 }}>City</label>
                    <input style={inp()} value={delivery.city} onChange={e=>setDelivery(d=>({...d,city:e.target.value}))} placeholder="Kempton Park" />
                  </div>
                  <div>
                    <label style={{ fontSize:11, color:"#a0a0b0", display:"block", marginBottom:4 }}>Province</label>
                    <input style={inp()} value={delivery.province} onChange={e=>setDelivery(d=>({...d,province:e.target.value}))} placeholder="Gauteng" />
                  </div>
                  <div>
                    <label style={{ fontSize:11, color:"#a0a0b0", display:"block", marginBottom:4 }}>Postal code</label>
                    <input style={inp()} value={delivery.postal_code} onChange={e=>setDelivery(d=>({...d,postal_code:e.target.value}))} placeholder="1618" />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Store credit */}
          {creditBalance > 0 && (
            <div style={card({ border: `1px solid ${useCredit ? "#10B981" : "#2a2a3a"}` })}>
              <label style={{ display:"flex", alignItems:"center", gap:10, cursor:"pointer" }}>
                <input type="checkbox" checked={useCredit} onChange={e => setUseCredit(e.target.checked)} style={{ width:18, height:18 }} />
                <div>
                  <div style={{ fontWeight:700, color:"#fff", fontSize:14 }}>Use my store credit</div>
                  <div style={{ fontSize:12, color:"#a0a0b0" }}>
                    You have <strong style={{ color:"#10B981" }}>R {creditBalance.toFixed(2)}</strong> store credit.
                    {noCreditTotal > 0 && (
                      <span style={{ color:"#fbbf24" }}> R {noCreditTotal.toFixed(2)} of this order is high-value cards that can&apos;t be paid for with store credit — credit covers the rest.</span>
                    )}
                    {useCredit && (fullyCredit
                      ? ` It covers this whole order — R ${(creditBalance - creditApplied).toFixed(2)} will be left over for next time.`
                      : ` R ${creditApplied.toFixed(2)} comes off this order; pay the remaining R ${amountDue.toFixed(2)} below.`)}
                  </div>
                </div>
              </label>
            </div>
          )}

          {/* Payment method */}
          {!fullyCredit && (
          <div style={card()}>
            <h2 style={{ fontSize:15, fontWeight:700, color:"#fff", margin:"0 0 14px" }}>{creditApplied > 0 ? `Pay the remaining R ${amountDue.toFixed(2)} with` : "Payment method"}</h2>
            <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
              {paymentOptions.map(opt => (
                <button key={opt.id} onClick={() => setPayment(opt.id)} style={{
                  background: payment===opt.id ? "#ff6b3515" : "#12121a",
                  border:`1px solid ${payment===opt.id?"#ff6b35":"#2a2a3a"}`,
                  borderRadius:8, padding:"12px 14px", cursor:"pointer", textAlign:"left",
                }}>
                  <div style={{ fontWeight:600, color:payment===opt.id?"#ff6b35":"#fff", fontSize:13, marginBottom:2 }}>{opt.label}</div>
                  <div style={{ fontSize:11, color:"#a0a0b0" }}>{opt.desc}</div>
                </button>
              ))}
            </div>

            {/* EFT banking details */}
            {payment === "eft" && (
              <div style={{ marginTop:14, background:"#12121a", border:"1px solid #2a2a3a", borderRadius:8, padding:14 }}>
                <div style={{ fontSize:13, fontWeight:600, color:"#fff", marginBottom:10 }}>Banking Details</div>
                {([
                  ["Account Name", EFT_DETAILS.name],
                  ["Bank",         EFT_DETAILS.bank],
                  ["Account Type", EFT_DETAILS.type],
                  ["Account Number", EFT_DETAILS.acc],
                  ["Branch Code",  EFT_DETAILS.branch],
                  ["Reference",    `${delivery.first_name} ${delivery.last_name}`.trim() || "Your name"],
                ] as [string,string][]).map(([lbl,val]) => (
                  <div key={lbl} style={{ display:"flex", justifyContent:"space-between", fontSize:12, marginBottom:6 }}>
                    <span style={{ color:"#a0a0b0" }}>{lbl}</span>
                    <span style={{ color:"#fff", fontWeight:lbl==="Account Number"?700:400 }}>{val}</span>
                  </div>
                ))}
                <div style={{ marginTop:10, fontSize:11, color:"#F59E0B" }}>
                  Send proof of payment to enquiries@pokebulk.co.za with your order number as reference.
                </div>
              </div>
            )}

            {/* PayFast card logos */}
            {payment === "payfast" && (
              <div style={{ marginTop:14, display:"flex", gap:6, flexWrap:"wrap" }}>
                {["VISA","Mastercard","Instant EFT","SnapScan"].map(m => (
                  <span key={m} style={{ fontSize:10, color:"#555", background:"#12121a", border:"1px solid #2a2a3a", borderRadius:4, padding:"2px 7px" }}>{m}</span>
                ))}
              </div>
            )}
          </div>
          )}

          {/* Order notes */}
          <div style={card()}>
            <h2 style={{ fontSize:15, fontWeight:700, color:"#fff", margin:"0 0 10px" }}>Order notes (optional)</h2>
            <textarea value={note} onChange={e=>setNote(e.target.value)} placeholder="Any special requests..."
              style={{ ...inp(), resize:"vertical", minHeight:70 }} />
          </div>
        </div>

        {/* RIGHT — Order summary */}
        <div style={{ position:"sticky", top:20 }}>
          <div style={card()}>
            <h2 style={{ fontSize:15, fontWeight:700, color:"#fff", margin:"0 0 14px" }}>Order summary</h2>
            <div style={{ display:"flex", flexDirection:"column", gap:8, marginBottom:14 }}>
              {items.map(item => (
                <div key={item.id} style={{ display:"flex", gap:10, alignItems:"center" }}>
                  {item.product.image_small_url && (
                    <img src={item.product.image_small_url} alt={item.product.name} style={{ width:36, height:50, objectFit:"cover", borderRadius:4, flexShrink:0 }} />
                  )}
                  <div style={{ flex:1, minWidth:0 }}>
                    <div style={{ fontSize:12, color:"#ddd", fontWeight:500, lineHeight:1.3 }}>{item.product.name}</div>
                    <div style={{ fontSize:11, color:"#555" }}>Qty {item.quantity}</div>
                    {item.product.sale_price && (
                      <div style={{ fontSize:11, marginTop:2 }}>
                        <span style={{ textDecoration:"line-through", color:"#777" }}>R {parseFloat(item.product.price).toFixed(2)}</span>
                        <span style={{ background:"#dc2626", color:"#fff", fontWeight:800, fontSize:9, borderRadius:4, padding:"1px 5px", marginLeft:6 }}>SALE -{parseFloat(item.product.sale_percent || '0')}%</span>
                      </div>
                    )}
                  </div>
                  <div style={{ fontSize:13, fontWeight:600, color:"#fff", flexShrink:0 }}>R {parseFloat(item.subtotal).toFixed(2)}</div>
                </div>
              ))}
            </div>

            <div style={{ borderTop:"1px solid #2a2a3a", paddingTop:12, display:"flex", flexDirection:"column", gap:6 }}>
              <div style={{ display:"flex", justifyContent:"space-between", fontSize:13, color:"#a0a0b0" }}>
                <span>Subtotal</span><span>R {cartSubtotal.toFixed(2)}</span>
              </div>
              {discountAmount > 0 && (
                <div style={{ display:"flex", justifyContent:"space-between", fontSize:13, color:"#10B981" }}>
                  <span>🤝 Community discount ({discountPercent.toFixed(0)}%)</span><span>-R {discountAmount.toFixed(2)}</span>
                </div>
              )}
              {saleSavings > 0.004 && (
                <div style={{ display:"flex", justifyContent:"space-between", fontSize:13, color:"#f87171", fontWeight:700 }}>
                  <span>🔥 Sale savings (already in your prices)</span><span>R {saleSavings.toFixed(2)}</span>
                </div>
              )}
              {couponWins && (
                <div style={{ display:"flex", justifyContent:"space-between", fontSize:13, color:"#10B981" }}>
                  <span>🎟 Coupon {coupon!.code}</span><span>-R {couponAmount.toFixed(2)}</span>
                </div>
              )}
              <div style={{ display:"flex", gap:6, margin:"4px 0" }}>
                <input value={couponInput} onChange={e => setCouponInput(e.target.value)} placeholder="Coupon code"
                  onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); applyCoupon(); } }}
                  style={{ flex:1, minWidth:0, background:"#0e0e16", border:"1px solid #2a2a3a", borderRadius:8, color:"#fff", padding:"8px 10px", fontSize:13, textTransform:"uppercase" }} />
                <button type="button" onClick={applyCoupon} disabled={couponBusy}
                  style={{ background:"#2a2a3a", border:"none", color:"#fff", borderRadius:8, padding:"8px 14px", fontSize:13, fontWeight:600, cursor:"pointer" }}>
                  {couponBusy ? "…" : "Apply"}
                </button>
              </div>
              {couponMsg && <div style={{ fontSize:12, color: coupon ? "#10B981" : "#EF4444" }}>{couponMsg}</div>}
              <div style={{ display:"flex", justifyContent:"space-between", fontSize:13, color:"#a0a0b0" }}>
                <span>Shipping</span>
                <span style={{ color:shippingCost===0?"#10B981":"#fff" }}>
                  {shippingCost===0?"FREE":`R ${shippingCost}.00`}
                </span>
              </div>
              <div style={{ display:"flex", justifyContent:"space-between", fontSize:16, fontWeight:700, color:"#fff", marginTop:6, paddingTop:8, borderTop:"1px solid #2a2a3a" }}>
                <span>Total</span>
                <span style={{ color: creditApplied > 0 ? "#fff" : "#ff6b35" }}>R {orderTotal.toFixed(2)}</span>
              </div>
              {creditApplied > 0 && (
                <>
                  <div style={{ display:"flex", justifyContent:"space-between", fontSize:13, color:"#10B981" }}>
                    <span>Store credit</span><span>-R {creditApplied.toFixed(2)}</span>
                  </div>
                  <div style={{ display:"flex", justifyContent:"space-between", fontSize:16, fontWeight:700, color:"#fff" }}>
                    <span>To pay</span><span style={{ color:"#ff6b35" }}>R {amountDue.toFixed(2)}</span>
                  </div>
                </>
              )}
            </div>

            {randPerBuck > 0 && cartTotal > 0 && Math.floor(cartTotal / randPerBuck) > 0 && (
              <div style={{ marginTop:10, fontSize:12, color:"#fbbf24" }}>
                ⭐ You&apos;ll earn about {Math.floor(cartTotal / randPerBuck)} Bulk Bucks on this order.
              </div>
            )}

            <PrepTimeCheckout courier={shipping !== "collection"} />

            {error && (
              <div style={{ background:"#EF444420", border:"1px solid #EF444440", borderRadius:8, padding:"10px 12px", marginTop:12, color:"#EF4444", fontSize:12 }}>
                {error}
                {stockIssue && (
                  <button
                    onClick={async () => {
                      const t = localStorage.getItem("access_token");
                      await fetch(`${API_URL}/api/cart/fix-stock/`, { method: "POST", headers: { Authorization: `Bearer ${t}` } }).catch(() => {});
                      window.dispatchEvent(new Event("pile-updated"));
                      window.location.reload();
                    }}
                    style={{ display:"block", marginTop:10, background:"#ff6b35", color:"#fff", border:"none", borderRadius:8, padding:"8px 14px", fontWeight:700, cursor:"pointer", fontSize:13 }}>
                    Fix my pile
                  </button>
                )}
              </div>
            )}

            <button onClick={placeOrder} disabled={placing} style={{
              width:"100%", background:placing?"#cc5528":"#ff6b35",
              color:"#fff", border:"none", borderRadius:8,
              padding:"14px", fontSize:15, fontWeight:700,
              cursor:placing?"not-allowed":"pointer", marginTop:14,
            }}>
              {btnLabel()}
            </button>

            <div style={{ textAlign:"center", marginTop:8, fontSize:11, color:"#555" }}>
              {btnNote()}
            </div>
          </div>

          <div style={{ marginTop:12 }}>
            <BackButton fallbackHref="/pile" style={{ fontSize:12 }}>← Back to pile</BackButton>
          </div>
        </div>
      </div>
    </div>
  );
}
