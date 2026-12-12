"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { T } from "./prefs";

/**
 * Installing PipLedger as an app. Chrome, Edge and Samsung Internet (Android, Windows, Mac)
 * offer an install prompt we can open from a button; Safari on iPhone and iPad can't, so
 * those get the two steps (Share, then Add to Home Screen).
 */

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let deferred: InstallPromptEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault(); // keep it for our button instead of the browser's mini bar
    deferred = e as InstallPromptEvent;
    emit();
  });
  window.addEventListener("appinstalled", () => {
    installed = true;
    deferred = null;
    emit();
  });
}

type Platform = "standalone" | "prompt" | "ios" | "other";

function platform(): Platform {
  if (typeof window === "undefined") return "other";
  const nav = navigator as Navigator & { standalone?: boolean };
  if (installed || window.matchMedia("(display-mode: standalone)").matches || nav.standalone) return "standalone";
  if (deferred) return "prompt";
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (ua.includes("Macintosh") && navigator.maxTouchPoints > 1);
  return ios ? "ios" : "other";
}

function usePlatform(): Platform {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    platform,
    () => "other",
  );
}

/** Register the service worker on every visit, so the browser knows PipLedger can be installed. */
function useServiceWorker() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
  }, []);
}

async function install(): Promise<boolean> {
  if (!deferred) return false;
  const e = deferred;
  deferred = null;
  await e.prompt();
  const { outcome } = await e.userChoice;
  emit();
  return outcome === "accepted";
}

function IosSteps() {
  return (
    <ol className="pl-install-steps">
      <li>
        <T>{"Tap Share"}</T>{" "}
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 3v12M8 7l4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" /></svg>{" "}
        <T>{"in Safari's toolbar."}</T>
      </li>
      <li><T>{"Choose \"Add to Home Screen\", then Add."}</T></li>
    </ol>
  );
}

const DISMISS_KEY = "pl-install-dismissed";

/** A small bar on phones and tablets inviting visitors to install the app (until they install it or close it for two weeks). */
export function InstallBanner() {
  useServiceWorker();
  const p = usePlatform();
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (p !== "prompt" && p !== "ios") return setShow(false);
    let dismissed = 0;
    try { dismissed = Number(localStorage.getItem(DISMISS_KEY) ?? 0); } catch {}
    const touch = window.matchMedia("(pointer: coarse)").matches;
    if (!touch || Date.now() - dismissed < 14 * 86_400_000) return;
    const id = setTimeout(() => setShow(true), 6000);
    return () => clearTimeout(id);
  }, [p]);
  if (!show) return null;
  const close = () => {
    try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch {}
    setShow(false);
  };
  return (
    <div className="pl-install-bar" role="dialog" aria-label="Install PipLedger">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icon-192.png" alt="" width={40} height={40} />
      <div className="pl-install-text">
        <b><T>{"Install PipLedger"}</T></b>
        {p === "ios" ? <IosSteps /> : <span><T>{"Open it from your home screen like an app, full screen, with alerts."}</T></span>}
      </div>
      {p === "prompt" && <button type="button" className="pl-btn pl-btn-primary" onClick={() => install().then(() => setShow(false))}><T>{"Install"}</T></button>}
      <button type="button" className="pl-install-close" onClick={close} aria-label="Close">×</button>
    </div>
  );
}

/** Settings card: install button or the steps for this device. */
export function InstallCard() {
  useServiceWorker();
  const p = usePlatform();
  const [done, setDone] = useState(false);
  return (
    <section className="pl-card">
      <div className="pl-card-head"><div className="pl-card-title"><T>{"Install the app"}</T></div></div>
      {p === "standalone" || done ? (
        <p className="pl-field-hint"><T>{"PipLedger is installed on this device. Open it from your home screen or app list."}</T></p>
      ) : (
        <>
          <p className="pl-field-hint"><T>{"Add PipLedger to your phone, tablet or computer: its own icon, full screen without the browser bar, quick shortcuts and alerts."}</T></p>
          {p === "prompt" && (
            <div className="pl-form-foot">
              <button type="button" className="pl-btn pl-btn-primary" onClick={() => install().then(setDone)}><T>{"Install PipLedger"}</T></button>
            </div>
          )}
          {p === "ios" && <IosSteps />}
          {p === "other" && (
            <ul className="pl-install-steps">
              <li><b>Android</b> · <T>{"In Chrome, open the ⋮ menu and choose \"Install app\" or \"Add to Home screen\"."}</T></li>
              <li><b>iPhone / iPad</b> · <T>{"In Safari, tap Share, then \"Add to Home Screen\"."}</T></li>
              <li><b><T>{"Computer"}</T></b> · <T>{"In Chrome or Edge, click the install icon at the right of the address bar."}</T></li>
            </ul>
          )}
        </>
      )}
    </section>
  );
}
