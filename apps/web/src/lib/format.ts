import { format, formatDistanceToNow, parseISO, isValid } from "date-fns";

export const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

export function parseDate(v?: string | null): Date | null {
  if (!v) return null;
  const d = v.length === 10 ? parseISO(v + "T00:00:00") : parseISO(v);
  return isValid(d) ? d : null;
}

export function fmtDate(v?: string | null, pattern = "MMM d, yyyy"): string {
  const d = parseDate(v);
  return d ? format(d, pattern) : "—";
}

export function fmtDateTime(v?: string | null): string {
  const d = parseDate(v);
  return d ? format(d, "MMM d, yyyy 'at' h:mm a") : "—";
}

export function fmtAgo(v?: string | null): string {
  const d = parseDate(v);
  return d ? formatDistanceToNow(d, { addSuffix: true }) : "—";
}

/** Preserves the difference between unknown (null) and zero. */
export function fmtMoney(v: number | null | undefined, currency = "USD"): string {
  if (v === null || v === undefined) return "Unknown";
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 2, minimumFractionDigits: v % 1 === 0 ? 0 : 2 }).format(v);
  } catch {
    return `${currency} ${v.toLocaleString()}`;
  }
}

export function fmtBytes(n?: number | null): string {
  if (!n && n !== 0) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function humanize(s?: string | null): string {
  if (!s) return "—";
  return s.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

export function numOrNull(v: string): number | null {
  if (v.trim() === "") return null;
  const n = Number(v.replace(/[$,\s]/g, ""));
  return Number.isFinite(n) ? n : null;
}

export function strOrNull(v: string): string | null {
  return v.trim() === "" ? null : v.trim();
}

export function storageUrl(objectPath?: string | null): string | null {
  return objectPath ? `${basePath}/api/storage${objectPath}` : null;
}

export function initials(name?: string | null): string {
  if (!name) return "?";
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("");
}

export function uid(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export const CURRENCIES = ["USD", "EUR", "GBP", "CAD"];

export function errMsg(e: unknown): string {
  if (e && typeof e === "object") {
    const d = (e as { data?: unknown }).data;
    if (d && typeof d === "object" && "error" in d) return String((d as { error: unknown }).error);
    if ("message" in e) return String((e as { message: unknown }).message);
  }
  return "Something went wrong.";
}
