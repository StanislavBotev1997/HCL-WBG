"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const PIN_THRESHOLD_PX = 120;

function distanceFromBottom(): number {
  const doc = document.documentElement;
  return doc.scrollHeight - (window.scrollY + window.innerHeight);
}

function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * Keeps new streamed content in view, but only while the user is already at
 * (or near) the bottom of the page. Scrolling up to read earlier content
 * "unpins" the view so it is never yanked away; `scrollToBottom` re-pins it.
 *
 * @param trigger value that changes whenever content grows
 * @param active  auto-scroll only while true (e.g. while streaming)
 */
export function useAutoScroll<T extends HTMLElement>(trigger: unknown, active: boolean) {
  const anchorRef = useRef<T>(null);
  const pinnedRef = useRef(true);
  const [isPinned, setIsPinned] = useState(true);

  useEffect(() => {
    const onScroll = () => {
      const pinned = distanceFromBottom() <= PIN_THRESHOLD_PX;
      if (pinned !== pinnedRef.current) {
        pinnedRef.current = pinned;
        setIsPinned(pinned);
      }
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!active || !pinnedRef.current) return;
    anchorRef.current?.scrollIntoView?.({ block: "end" });
  }, [trigger, active]);

  const scrollToBottom = useCallback(() => {
    pinnedRef.current = true;
    setIsPinned(true);
    anchorRef.current?.scrollIntoView?.({
      block: "end",
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
  }, []);

  return { anchorRef, isPinned, scrollToBottom };
}
