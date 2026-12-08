import { authFetch } from "@/lib/api";
const API_URL = process.env.NEXT_PUBLIC_API_URL || "https://pokemart-api-production.up.railway.app";

// Public GET that also sends the login token when there is one (so "your bid" shows), but never fails for guests.
export async function auctionGet(path: string): Promise<Response> {
  if (typeof window !== "undefined" && localStorage.getItem("access_token")) {
    try { return await authFetch(path); } catch { /* fall through to guest */ }
  }
  return fetch(`${API_URL}${path}`);
}

export const rand = (v: string | number) => `R${Number(v).toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function countdown(ms: number): string {
  if (ms <= 0) return "Ended";
  const s = Math.floor(ms / 1000), d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m ${sec}s`;
  return `${m}m ${sec}s`;
}
