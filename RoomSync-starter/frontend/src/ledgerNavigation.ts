import { useEffect, useState, type MouseEvent } from "react";

export function ledgerLocation() {
  const params = new URLSearchParams(window.location.search);
  const id = (name: string) => {
    const raw = params.get(name);
    return raw === null ? null : /^[1-9][0-9]*$/.test(raw) && Number.isSafeInteger(Number(raw)) ? Number(raw) : -1;
  };
  return { expenseId: id("expense"), shareId: id("share"), resolution: params.get("view") === "resolution",
    invalid: params.has("view") && params.get("view") !== "resolution" || params.has("share") && !params.has("expense") };
}
export function useLedgerLocation() {
  const [location, setLocation] = useState(ledgerLocation);
  useEffect(() => {
    const read = () => setLocation(ledgerLocation());
    window.addEventListener("popstate", read);
    window.addEventListener("roomsync:navigate", read);
    return () => { window.removeEventListener("popstate", read); window.removeEventListener("roomsync:navigate", read); };
  }, []);
  return location;
}
export function detailAddress(expenseId: number, shareId?: number, resolution = false) {
  const params = new URLSearchParams({ expense: String(expenseId) });
  if (shareId !== undefined) params.set("share", String(shareId));
  if (resolution) params.set("view", "resolution");
  return window.location.pathname + "?" + params.toString();
}
export function navigateLedger(address: string, replace = false) {
  window.history[replace || new URL(address, window.location.href).href === window.location.href ? "replaceState" : "pushState"](null, "", address);
  window.dispatchEvent(new Event("roomsync:navigate"));
  requestAnimationFrame(() => document.getElementById("detail-heading")?.focus());
}
export function followLedger(event: MouseEvent<HTMLAnchorElement>) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault(); navigateLedger(event.currentTarget.href);
}
