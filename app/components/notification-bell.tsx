"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

export type AppNotification = { id: string; kind: string; title: string; body: string; href: string; read: boolean; date: string };
type Feed = { notifications: AppNotification[]; unread: number };

const REFRESH_MS = 60_000;
const DOT: Record<string, string> = { pay_in_received: "#11b01e", split_completed: "#33a7f5", transfer_failed: "#af4b4b", transfer_returned: "#af4b4b" };

export const loadNotifications = (): Promise<Feed | null> => fetch("/api/notifications", { cache: "no-store" }).then((response) => (response.ok ? response.json() : null)).catch(() => null);

function ago(value: string) {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(value).getTime()) / 60_000));
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)}h ago`;
  return new Date(value).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** The header bell: unread count, and the latest notifications when opened. Opening marks them read. */
export default function NotificationBell() {
  const [feed, setFeed] = useState<Feed | null>(null);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    const refresh = () => { void loadNotifications().then((next) => { if (live && next) setFeed(next); }); };
    refresh();
    const timer = window.setInterval(refresh, REFRESH_MS);
    return () => { live = false; window.clearInterval(timer); };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    const onDown = (event: MouseEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("mousedown", onDown); };
  }, [open]);

  function toggle() {
    const opening = !open;
    setOpen(opening);
    if (opening && feed?.unread) {
      // The rows keep their unread look until the panel is closed; only the badge clears.
      void fetch("/api/notifications/read", { method: "POST" }).then((response) => { if (response.ok) setFeed((current) => current && { ...current, unread: 0 }); }).catch(() => undefined);
    }
    if (!opening) setFeed((current) => current && { ...current, notifications: current.notifications.map((item) => ({ ...item, read: true })) });
  }

  const unread = feed?.unread ?? 0;
  return (
    <div ref={root} className="relative hidden sm:block">
      <button type="button" aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"} aria-haspopup="dialog" aria-expanded={open} onClick={toggle} className="relative flex size-10 items-center justify-center rounded-xl border border-[#e4e4e4] transition-colors hover:bg-[#f9f9f9]">
        <Image src="/dashboard/notification.svg" alt="" width={20} height={20} unoptimized />
        {unread > 0 && <span aria-hidden="true" className="absolute -right-1.5 -top-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#fc4f24] px-1 text-[10px] font-semibold leading-none text-white">{unread > 9 ? "9+" : unread}</span>}
      </button>
      {open && (
        <div role="dialog" aria-label="Notifications" className="absolute right-0 top-12 z-10 flex max-h-[min(520px,calc(100svh-90px))] w-[min(400px,calc(100vw-32px))] flex-col overflow-hidden rounded-[20px] border border-[#e4e4e4] bg-white text-[#171918] shadow-[0_16px_40px_-12px_#00000040]">
          <div className="flex items-center justify-between border-b border-[#e9eaeb] px-6 py-4">
            <h2 className="text-base font-semibold">Notifications</h2>
            <button type="button" aria-label="Close" onClick={toggle} className="flex size-8 items-center justify-center text-2xl leading-none text-[#555653]">×</button>
          </div>
          {!feed?.notifications.length
            ? <p className="px-6 py-10 text-center text-sm text-[#555653]">{feed ? "Nothing yet. You will hear from us when money arrives or a split runs." : "Loading..."}</p>
            : <ul className="overflow-y-auto">
                {feed.notifications.map((item) => (
                  <li key={item.id} className="border-b border-[#f0f0f0] last:border-b-0">
                    <Link href={item.href} onClick={toggle} className={`flex gap-3 px-6 py-4 transition-colors hover:bg-[#f9f9f9] ${item.read ? "" : "bg-[#f5fbff]"}`}>
                      <i aria-hidden="true" className="mt-1.5 size-2 shrink-0 rounded-full" style={{ background: DOT[item.kind] ?? "#555653" }} />
                      <span className="flex min-w-0 flex-1 flex-col gap-1">
                        <span className="flex items-baseline justify-between gap-3"><span className={`text-sm ${item.read ? "font-medium" : "font-semibold"}`}>{item.title}</span><span className="shrink-0 text-xs text-[#717680]">{ago(item.date)}</span></span>
                        <span className="text-sm leading-5 text-[#555653]">{item.body}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>}
        </div>
      )}
    </div>
  );
}
