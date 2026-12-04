"use client";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { authFetch, SessionExpiredError } from "@/lib/api";

// Trade Day flyer (Michael, 2026-12-04): built from the cards currently IN THE BAG (Staff > Orders > Trade Day),
// using their images. Edit the headline / date / contact below, then Print -> "Save as PDF" (or print on paper).

interface Item { id: number; code: string; name: string; set_name: string; card_number: string; variant: string; quantity: number; unit_price: number; image_url: string }

const money = (n: number) => `R${n.toLocaleString("en-US", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
const nextSaturday = () => {
  const d = new Date();
  d.setDate(d.getDate() + ((6 - d.getDay() + 7) % 7));
  return d.toLocaleDateString("en-ZA", { weekday: "long", day: "numeric", month: "long" });
};

export default function TradeFlyerPage() {
  const [staff, setStaff] = useState<boolean | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [error, setError] = useState("");
  const [title, setTitle] = useState("TRADE DAY");
  const [sub, setSub] = useState(`Come see me ${nextSaturday()}`);
  const [tag, setTag] = useState("Cards for sale & trade — bring your binder!");
  const [contact, setContact] = useState("WhatsApp 074 488 6919  ·  pokebulk.co.za");
  const [showPrices, setShowPrices] = useState(false);   // off by default (Michael, 2026-12-04)
  const [showNames, setShowNames] = useState(true);
  const [cols, setCols] = useState(0); // 0 = auto
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    try {
      const raw = localStorage.getItem("user");
      const u = raw ? JSON.parse(raw) : null;
      setStaff(!!(u && (u.is_staff || u.is_superuser)));
    } catch { setStaff(false); }
  }, []);

  useEffect(() => {
    if (!staff) return;
    authFetch("/api/orders/admin/trade-day/?status=out").then((r) => r.json())
      .then((d) => setItems(d.results || []))
      .catch((e) => setError(e instanceof SessionExpiredError ? "Session expired — please log in again." : "Could not load the bag."));
  }, [staff]);

  if (staff === null) return null;
  if (!staff) return <div style={{ padding: 40, color: "#aaa" }}>Staff access only.</div>;

  const n = items.length;
  // Auto columns: the fewest columns (= biggest cards) that still fit every card on ONE A4 page.
  // Sheet is 198 x 284 mm (A4 less a 6 mm margin). Body area ≈ 190 mm tall x 182 mm wide after the header, tagline
  // and footer; each cell = card image (63:88) + ~11 mm for name + price.
  const fits = (k: number) => {
    const w = (182 - 4 * (k - 1)) / k;
    const rows = Math.ceil(Math.max(n, 1) / k);
    const extra = (showNames ? 7 : 0) + (showPrices ? 4 : 0) + 1;   // text under each card
    return rows * (w * 88 / 63 + extra) + (rows - 1) * 4 <= 190;
  };
  let autoCols = 8;
  for (let k = 2; k <= 8; k++) { if (fits(k)) { autoCols = k; break; } }
  const c = cols || autoCols;
  const inp: React.CSSProperties = { background: "#14141f", border: "1px solid #2a2a3a", color: "#fff", padding: "7px 9px", borderRadius: 6, fontSize: 13 };

  if (!mounted) return null;
  // Rendered straight into <body> (a portal) so that when printing, the site's menu / layout can be hidden
  // completely and the flyer prints alone on a clean A4 page.
  return createPortal(
    <div className="flyer-portal" style={{ position: "fixed", inset: 0, overflow: "auto", zIndex: 100000, background: "#0e0e16", padding: "16px 12px" }}>
      <style>{`
        @page { size: A4 portrait; margin: 6mm; }
        @media print {
          html, body { background: #fff !important; width: 198mm !important; height: auto !important; overflow: visible !important; margin: 0 !important; padding: 0 !important; }
          body > *:not(.flyer-portal) { display: none !important; }
          .flyer-portal { position: static !important; inset: auto !important; overflow: visible !important; background: #fff !important; padding: 0 !important; height: auto !important; }
          .no-print { display: none !important; }
          .sheet { box-shadow: none !important; margin: 0 !important; width: 198mm !important; height: 284mm !important; overflow: hidden !important; break-after: avoid; }
          * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        }
      `}</style>

      <div className="no-print" style={{ maxWidth: 800, margin: "0 auto 16px", display: "grid", gap: 8 }}>
        <a href="/staff/orders" style={{ color: "#ff6b35", fontSize: 13, textDecoration: "none" }}>← Back to Staff Orders</a>
        <div style={{ color: "#fff", fontWeight: 700, fontSize: 16 }}>🖼 Trade Day flyer <span style={{ color: "#888", fontWeight: 400, fontSize: 12 }}>— {n} card{n === 1 ? "" : "s"} from the bag</span></div>
        {error && <div style={{ color: "#EF4444", fontSize: 13 }}>{error}</div>}
        <input style={inp} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Headline" />
        <input style={inp} value={sub} onChange={(e) => setSub(e.target.value)} placeholder="Date / place line" />
        <input style={inp} value={tag} onChange={(e) => setTag(e.target.value)} placeholder="Tagline" />
        <input style={inp} value={contact} onChange={(e) => setContact(e.target.value)} placeholder="Contact line" />
        <div style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "center", color: "#ccc", fontSize: 12 }}>
          <label><input type="checkbox" checked={showPrices} onChange={(e) => setShowPrices(e.target.checked)} /> Show prices</label>
          <label><input type="checkbox" checked={showNames} onChange={(e) => setShowNames(e.target.checked)} /> Show names</label>
          <label>Columns{" "}
            <select style={{ ...inp, padding: "4px 6px" }} value={cols} onChange={(e) => setCols(Number(e.target.value))}>
              <option value={0}>Auto (fit one page)</option>{[2, 3, 4, 5, 6, 7, 8].map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
          </label>
          <button onClick={() => window.print()} style={{ marginLeft: "auto", background: "#ff6b35", color: "#fff", border: "none", borderRadius: 6, padding: "9px 18px", fontWeight: 700, cursor: "pointer" }}>
            🖨 Print / Save as PDF
          </button>
        </div>
      </div>

      {/* A4 portrait sheet */}
      <div className="sheet" style={{ width: "198mm", height: "284mm", overflow: "hidden", margin: "0 auto", background: "#fff", boxShadow: "0 4px 30px rgba(0,0,0,.5)", display: "flex", flexDirection: "column", fontFamily: "Arial, Helvetica, sans-serif" }}>
        <div style={{ background: "linear-gradient(135deg,#1a1a2e 0%,#2b2250 100%)", color: "#fff", padding: "9mm 10mm 7mm", display: "flex", alignItems: "center", gap: "8mm", borderBottom: "2.5mm solid #ff6b35" }}>
          <img src="/pokebulk-logo.png" alt="PokeBulk SA" style={{ height: "30mm", width: "30mm", objectFit: "contain" }} />
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: "17mm", fontWeight: 900, lineHeight: 1, letterSpacing: "0.5mm", color: "#ff6b35" }}>{title}</div>
            <div style={{ fontSize: "6.5mm", fontWeight: 700, marginTop: "2.5mm" }}>{sub}</div>
          </div>
        </div>
        <div style={{ background: "#ff6b35", color: "#fff", textAlign: "center", fontWeight: 800, fontSize: "5mm", padding: "2.5mm 6mm" }}>{tag}</div>

        <div style={{ flex: 1, padding: "7mm 8mm", display: "grid", gridTemplateColumns: `repeat(${c}, 1fr)`, gap: "4mm", alignContent: "start" }}>
          {items.map((it) => (
            <div key={it.id} style={{ textAlign: "center", breakInside: "avoid" }}>
              {it.image_url
                ? <img src={it.image_url} alt={it.name} style={{ width: "100%", aspectRatio: "63 / 88", objectFit: "contain", borderRadius: "2mm", boxShadow: "0 1px 5px rgba(0,0,0,.35)" }} />
                : <div style={{ width: "100%", aspectRatio: "63 / 88", background: "#eee", borderRadius: "2mm", fontSize: "3mm", color: "#999", display: "flex", alignItems: "center", justifyContent: "center" }}>{it.name}</div>}
              {showNames && <div style={{ fontSize: c >= 7 ? "2.2mm" : c >= 5 ? "2.6mm" : "3.2mm", fontWeight: 700, color: "#1a1a2e", marginTop: "1.2mm", lineHeight: 1.15, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{it.name}</div>}
              {showPrices && <div style={{ fontSize: c >= 7 ? "3.4mm" : c >= 5 ? "4mm" : "5mm", fontWeight: 900, color: "#ff6b35", marginTop: "0.5mm" }}>{money(it.unit_price)}</div>}
            </div>
          ))}
          {n === 0 && !error && <div style={{ gridColumn: "1 / -1", textAlign: "center", color: "#999", padding: "30mm 0" }}>The bag is empty — add cards on the Trade Day tab first.</div>}
        </div>

        <div style={{ background: "#1a1a2e", color: "#fff", textAlign: "center", padding: "5mm 8mm", fontSize: "4.5mm", fontWeight: 700 }}>
          {contact}
          <div style={{ fontSize: "3mm", fontWeight: 400, color: "#aaa", marginTop: "1mm" }}>Prices in Rand · stock limited, first come first served · trades welcome</div>
        </div>
      </div>
    </div>,
    document.body
  );
}
