"use client";

/**
 * The parts every popover control needs, in one place.
 *
 * Select and DateField both hang a panel off a field. Both have to escape a
 * parent's overflow, stay inside the window, flip up when the bottom of the
 * screen is close, and close when the page is clicked or scrolled away from.
 * Written twice they drift apart; written once they behave the same, which is
 * the point of having a shared set of controls at all.
 */

import { useCallback, useEffect, useLayoutEffect, useState } from "react";

/**
 * Touch devices keep the browser's own control.
 *
 * `pointer: coarse` is the honest test — a narrow window on a laptop is still
 * a mouse, and a tablet with a keyboard attached still wants the OS picker.
 * Width is not a proxy for this and never was.
 */
export function useCoarsePointer() {
  const [coarse, setCoarse] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const query = window.matchMedia("(pointer: coarse)");
    const sync = () => setCoarse(query.matches);
    sync();
    query.addEventListener?.("change", sync);
    return () => query.removeEventListener?.("change", sync);
  }, []);
  return coarse;
}

/**
 * Where to draw the panel, in viewport coordinates.
 *
 * Returns `rect` (what the panel is positioned with) and `flipped` (whether it
 * opens upwards). Recomputed on scroll and resize while open, so the panel
 * follows its field instead of being left behind.
 *
 * `preferredWidth` is a minimum, not a width: a narrow field — the header's
 * class pill — still gets a readable panel.
 */
export function usePopoverAnchor(triggerRef, open, { preferredWidth, minHeight = 240 } = {}) {
  const [rect, setRect] = useState(null);
  const [flipped, setFlipped] = useState(false);

  const place = useCallback(() => {
    const node = triggerRef.current;
    if (!node) return;
    const box = node.getBoundingClientRect();

    const below = window.innerHeight - box.bottom;
    setFlipped(below < minHeight && box.top > below);

    const width = Math.min(preferredWidth || Math.max(box.width, 200), window.innerWidth - 16);
    const left = Math.max(8, Math.min(box.left, window.innerWidth - width - 8));

    setRect({ top: box.bottom + 4, bottom: window.innerHeight - box.top + 4, left, width });
  }, [triggerRef, preferredWidth, minHeight]);

  useLayoutEffect(() => {
    if (!open) return;
    place();
    const onMove = () => place();
    // Capture phase: a scrolling ancestor does not bubble its scroll event.
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", onMove);
    return () => {
      window.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", onMove);
    };
  }, [open, place]);

  return { rect, flipped };
}

/** Close when the pointer goes down anywhere outside the field and its panel. */
export function useDismissOnOutside(refs, open, close) {
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event) => {
      if (refs.some((ref) => ref.current?.contains(event.target))) return;
      close();
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
    };
    // refs is a fresh array each render; its contents are stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, close]);
}

/** Panel chrome shared by both controls, so they read as one system. */
export function panelStyle({ rect, flipped, palette, maxHeight = 280 }) {
  return {
    position: "fixed",
    left: rect.left,
    width: rect.width,
    ...(flipped ? { bottom: rect.bottom } : { top: rect.top }),
    maxHeight,
    overflowY: "auto",
    borderRadius: 10,
    zIndex: 1000,
    ...palette,
  };
}
