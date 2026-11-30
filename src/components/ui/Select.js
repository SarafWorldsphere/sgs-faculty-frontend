"use client";

/**
 * The one dropdown for the faculty module.
 *
 * Replaces the native <select>, which drew its own arrow. The browser places
 * that arrow itself and ignores our padding, so the text sat 12px from the
 * left while the arrow sat about 5px from the right — a different gap again on
 * Safari and on Windows. The arrow here is ours, so both insets match and the
 * control looks the same everywhere.
 *
 * What it adds over the native control: a styled list (the OS menu cannot be
 * themed), long labels that wrap instead of truncating, a filter box once the
 * list is long enough to scroll, and option groups that look like groups.
 *
 * What it keeps from the native control:
 *
 *   - On touch devices it IS a native <select>. The OS wheel picker beats any
 *     web dropdown on a phone, so below the pointer check this renders the
 *     real thing and only the closed field is styled.
 *   - Keyboard and screen-reader behaviour is implemented rather than lost:
 *     combobox/listbox roles, aria-activedescendant, arrows, Home/End,
 *     typeahead, Enter, Escape, and focus returning to the trigger.
 *   - The list is rendered in a portal, fixed to the trigger's rect, so a
 *     parent with overflow:hidden cannot clip it. That was the other reason
 *     the header kept a native select.
 */

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

/** Options may be plain strings, or objects. Everything else is normalised to this. */
function normalise(options, getId, getLabel) {
  return (options || []).map((option) => {
    if (option === null || option === undefined) return null;
    if (typeof option === "string" || typeof option === "number") {
      return { value: String(option), label: String(option), group: "", disabled: false };
    }
    const value = getId ? getId(option) : option.value ?? option.id;
    const label = getLabel ? getLabel(option) : option.label ?? option.name ?? String(value);
    return {
      value: value === undefined || value === null ? "" : String(value),
      label: String(label),
      group: option.group || "",
      disabled: Boolean(option.disabled),
    };
  }).filter(Boolean);
}

/**
 * Touch devices keep the native control. `pointer: coarse` is the honest test —
 * a narrow window on a laptop is still a mouse, and a tablet with a keyboard
 * still wants the picker.
 */
function useCoarsePointer() {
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
 * Borders are written as longhand throughout.
 *
 * The open state changes only the colour, and React warns when a `borderColor`
 * is added next to a `border` shorthand on re-render — the two disagree about
 * what the other sides should be, and the browser's answer differs by engine.
 * Callers still pass `border: "1px solid …"`, so a shorthand arriving from the
 * outside is split here rather than rejected.
 */
function splitBorder(style) {
  if (!style || !style.border) return style;
  const { border, ...rest } = style;
  const match = String(border).match(/^\s*(\S+)\s+(\S+)\s+(.+?)\s*$/);
  if (!match) return style;
  return { ...rest, borderWidth: match[1], borderStyle: match[2], borderColor: match[3] };
}

const TONES = {
  light: {
    field: { background: "#FFFFFF", borderWidth: "1.5px", borderStyle: "solid", borderColor: "#E2E8F0", color: "#0F172A" },
    fieldOpen: { borderColor: "#7F77DD", boxShadow: "0 0 0 3px rgba(127,119,221,0.15)" },
    chevron: "#64748B",
    placeholder: "#94A3B8",
    menu: { background: "#FFFFFF", border: "1px solid #E2E8F0", boxShadow: "0 12px 28px rgba(15,23,42,0.14)" },
    optionText: "#0F172A",
    groupText: "#64748B",
    activeBg: "#F1F5F9",
    selectedBg: "rgba(127,119,221,0.12)",
    selectedText: "#4F46E5",
    divider: "#E2E8F0",
  },
  dark: {
    field: { background: "rgba(255,255,255,0.06)", borderWidth: "1.5px", borderStyle: "solid", borderColor: "rgba(255,255,255,0.14)", color: "#E8EAF6" },
    fieldOpen: { borderColor: "#7F77DD", boxShadow: "0 0 0 3px rgba(127,119,221,0.25)" },
    chevron: "#8B8FB8",
    placeholder: "#6F74A0",
    menu: { background: "#1C1F45", border: "1px solid rgba(255,255,255,0.14)", boxShadow: "0 12px 28px rgba(0,0,0,0.45)" },
    optionText: "#C9CCE8",
    groupText: "#8B8FB8",
    activeBg: "rgba(255,255,255,0.07)",
    selectedBg: "rgba(127,119,221,0.22)",
    selectedText: "#FFFFFF",
    divider: "rgba(255,255,255,0.10)",
  },
  pill: {
    field: { background: "#EEF2FF", borderWidth: "1px", borderStyle: "solid", borderColor: "#DDD6FE", color: "#4F46E5" },
    fieldOpen: { borderColor: "#7F77DD", boxShadow: "0 0 0 3px rgba(127,119,221,0.18)" },
    chevron: "#6366F1",
    placeholder: "#818CF8",
    menu: { background: "#FFFFFF", border: "1px solid #E2E8F0", boxShadow: "0 12px 28px rgba(15,23,42,0.14)" },
    optionText: "#0F172A",
    groupText: "#64748B",
    activeBg: "#F1F5F9",
    selectedBg: "rgba(127,119,221,0.12)",
    selectedText: "#4F46E5",
    divider: "#E2E8F0",
  },
};

const SIZES = {
  sm: { height: 34, padding: "0 10px", font: 13, radius: 8 },
  md: { height: 42, padding: "0 12px", font: 13, radius: 10 },
  pill: { height: 26, padding: "0 10px", font: 12, radius: 999 },
};

/** Long lists get a filter box. Short ones do not need one and look cluttered with it. */
const FILTER_THRESHOLD = 8;

export default function Select({
  value,
  onChange,
  options,
  getId,
  getLabel,
  placeholder = "Select",
  disabled = false,
  searchable,
  tone = "light",
  size = "md",
  label,
  id,
  name,
  title,
  className = "",
  style,
  menuWidth,
  "aria-label": ariaLabel,
}) {
  const items = useMemo(() => normalise(options, getId, getLabel), [options, getId, getLabel]);
  const palette = TONES[tone] || TONES.light;
  const metrics = SIZES[size] || SIZES.md;
  const coarse = useCoarsePointer();

  const reactId = useId();
  const listId = `${id || reactId}-listbox`;
  const triggerId = id || `${reactId}-trigger`;

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);
  const [rect, setRect] = useState(null);
  const [flipped, setFlipped] = useState(false);

  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const searchRef = useRef(null);
  const typeahead = useRef({ text: "", at: 0 });

  const current = useMemo(
    () => items.find((item) => item.value === (value === null || value === undefined ? "" : String(value))),
    [items, value]
  );

  const showFilter = searchable ?? items.length >= FILTER_THRESHOLD;

  const visible = useMemo(() => {
    if (!query.trim()) return items;
    const needle = query.trim().toLowerCase();
    return items.filter((item) => item.label.toLowerCase().includes(needle));
  }, [items, query]);

  /** Group headers are drawn between options, so the flat list stays the keyboard model. */
  const rows = useMemo(() => {
    const out = [];
    let lastGroup = null;
    visible.forEach((item, index) => {
      if (item.group && item.group !== lastGroup) out.push({ kind: "group", label: item.group });
      lastGroup = item.group || null;
      out.push({ kind: "option", item, index });
    });
    return out;
  }, [visible]);

  const place = useCallback(() => {
    const node = triggerRef.current;
    if (!node) return;
    const box = node.getBoundingClientRect();

    // Open upwards when there is more room above than below.
    const below = window.innerHeight - box.bottom;
    setFlipped(below < 240 && box.top > below);

    // Keep the panel inside the window. A narrow field (the header's class
    // pill) gets a wider menu than itself, and a field near the right edge
    // would otherwise push that menu off screen.
    const width = Math.min(menuWidth || Math.max(box.width, 200), window.innerWidth - 16);
    const left = Math.max(8, Math.min(box.left, window.innerWidth - width - 8));

    setRect({ top: box.bottom + 4, bottom: window.innerHeight - box.top + 4, left, width });
  }, [menuWidth]);

  useLayoutEffect(() => {
    if (!open) return;
    place();
    const onMove = () => place();
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", onMove);
    return () => {
      window.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", onMove);
    };
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event) => {
      if (triggerRef.current?.contains(event.target)) return;
      if (menuRef.current?.contains(event.target)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
    };
  }, [open]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setActiveIndex(-1);
      return;
    }
    const at = visible.findIndex((item) => item.value === current?.value);
    setActiveIndex(at >= 0 ? at : visible.findIndex((item) => !item.disabled));
    if (showFilter) requestAnimationFrame(() => searchRef.current?.focus());
    // visible/current are intentionally read once, when the menu opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  /** Keep the highlighted row on screen as the arrows move through a long list. */
  useEffect(() => {
    if (!open || activeIndex < 0) return;
    const node = menuRef.current?.querySelector(`[data-index="${activeIndex}"]`);
    // Optional call: jsdom has no scrollIntoView, and neither do some embedded
    // webviews. Not scrolling is a cosmetic loss, not a broken dropdown.
    node?.scrollIntoView?.({ block: "nearest" });
  }, [open, activeIndex]);

  const commit = useCallback(
    (item) => {
      if (!item || item.disabled) return;
      onChange?.(item.value);
      setOpen(false);
      triggerRef.current?.focus();
    },
    [onChange]
  );

  const step = useCallback(
    (from, direction) => {
      if (!visible.length) return -1;
      let next = from;
      for (let hops = 0; hops < visible.length; hops += 1) {
        next = (next + direction + visible.length) % visible.length;
        if (!visible[next].disabled) return next;
      }
      return -1;
    },
    [visible]
  );

  const onKeyDown = (event) => {
    if (disabled) return;

    if (!open) {
      if (["Enter", " ", "ArrowDown", "ArrowUp"].includes(event.key)) {
        event.preventDefault();
        setOpen(true);
      }
      return;
    }

    switch (event.key) {
      case "Escape":
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
        return;
      case "Tab":
        setOpen(false);
        return;
      case "ArrowDown":
        event.preventDefault();
        setActiveIndex((at) => step(at, 1));
        return;
      case "ArrowUp":
        event.preventDefault();
        setActiveIndex((at) => step(at, -1));
        return;
      case "Home":
        event.preventDefault();
        setActiveIndex(step(-1, 1));
        return;
      case "End":
        event.preventDefault();
        setActiveIndex(step(0, -1));
        return;
      case "Enter":
        event.preventDefault();
        commit(visible[activeIndex]);
        return;
      default:
        break;
    }

    // Typeahead, for the closed-list habit of typing the first letters.
    // Skipped while the filter box has the keystrokes.
    if (!showFilter && event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
      const now = Date.now();
      typeahead.current.text = now - typeahead.current.at > 700 ? event.key : typeahead.current.text + event.key;
      typeahead.current.at = now;
      const needle = typeahead.current.text.toLowerCase();
      const at = visible.findIndex((item) => !item.disabled && item.label.toLowerCase().startsWith(needle));
      if (at >= 0) setActiveIndex(at);
    }
  };

  const fieldStyle = {
    height: metrics.height,
    padding: metrics.padding,
    borderRadius: metrics.radius,
    fontSize: metrics.font,
    width: "100%",
    boxSizing: "border-box",
    display: "flex",
    alignItems: "center",
    gap: 8,
    cursor: disabled ? "not-allowed" : "pointer",
    opacity: disabled ? 0.5 : 1,
    textAlign: "left",
    outline: "none",
    transition: "border-color 150ms, box-shadow 150ms",
    ...palette.field,
    ...splitBorder(style),
    // Last, so a caller's own border colour still gives way to the open state.
    ...(open ? palette.fieldOpen : null),
  };

  // Touch: the real control, so the OS picker opens. Only the box is ours.
  if (coarse) {
    return (
      <div className={className} style={{ position: "relative", width: "100%" }}>
        <select
          id={triggerId}
          name={name}
          title={title}
          aria-label={ariaLabel || label}
          value={current ? current.value : ""}
          disabled={disabled}
          onChange={(event) => onChange?.(event.target.value)}
          style={{ ...fieldStyle, appearance: "none", WebkitAppearance: "none", display: "block", paddingRight: 32 }}
        >
          {!current && <option value="">{placeholder}</option>}
          {items.map((item) => (
            <option key={item.value} value={item.value} disabled={item.disabled}>
              {item.label}
            </option>
          ))}
        </select>
        <Chevron color={palette.chevron} open={false} style={{ position: "absolute", right: 10, top: "50%", transform: "translateY(-50%)", pointerEvents: "none" }} />
      </div>
    );
  }

  const menu = open && rect && typeof document !== "undefined"
    ? createPortal(
        <div
          ref={menuRef}
          style={{
            position: "fixed",
            left: rect.left,
            width: rect.width,
            ...(flipped ? { bottom: rect.bottom } : { top: rect.top }),
            maxHeight: 280,
            overflowY: "auto",
            borderRadius: 10,
            zIndex: 1000,
            ...palette.menu,
          }}
        >
          {showFilter && (
            <div style={{ padding: "8px 10px", borderBottom: `1px solid ${palette.divider}`, position: "sticky", top: 0, background: palette.menu.background }}>
              <input
                ref={searchRef}
                value={query}
                onChange={(event) => { setQuery(event.target.value); setActiveIndex(0); }}
                onKeyDown={onKeyDown}
                placeholder="Filter"
                aria-label="Filter options"
                style={{
                  width: "100%",
                  border: "none",
                  outline: "none",
                  background: "transparent",
                  fontSize: 13,
                  color: palette.optionText,
                }}
              />
            </div>
          )}

          <ul id={listId} role="listbox" aria-label={ariaLabel || label || placeholder} style={{ listStyle: "none", margin: 0, padding: 5 }}>
            {rows.length === 0 && (
              <li style={{ padding: "10px 10px", fontSize: 12, color: palette.groupText }}>No matches</li>
            )}
            {rows.map((row, key) =>
              row.kind === "group" ? (
                <li
                  key={`group-${row.label}-${key}`}
                  role="presentation"
                  style={{ padding: "8px 10px 4px", fontSize: 11, letterSpacing: "0.3px", color: palette.groupText }}
                >
                  {row.label}
                </li>
              ) : (
                <li
                  key={row.item.value || `option-${key}`}
                  id={`${listId}-option-${row.index}`}
                  data-index={row.index}
                  role="option"
                  aria-selected={row.item.value === current?.value}
                  aria-disabled={row.item.disabled || undefined}
                  onMouseEnter={() => !row.item.disabled && setActiveIndex(row.index)}
                  onClick={() => commit(row.item)}
                  style={{
                    padding: "8px 10px",
                    borderRadius: 7,
                    fontSize: 12,
                    lineHeight: 1.35,
                    cursor: row.item.disabled ? "not-allowed" : "pointer",
                    opacity: row.item.disabled ? 0.45 : 1,
                    display: "flex",
                    alignItems: "center",
                    gap: 7,
                    color: row.item.value === current?.value ? palette.selectedText : palette.optionText,
                    background:
                      row.item.value === current?.value
                        ? palette.selectedBg
                        : row.index === activeIndex
                          ? palette.activeBg
                          : "transparent",
                  }}
                >
                  <span style={{ flex: 1 }}>{row.item.label}</span>
                  {row.item.value === current?.value && <Tick color={palette.selectedText} />}
                </li>
              )
            )}
          </ul>
        </div>,
        document.body
      )
    : null;

  return (
    <div className={className} style={{ width: "100%" }}>
      <button
        type="button"
        ref={triggerRef}
        id={triggerId}
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && activeIndex >= 0 ? `${listId}-option-${activeIndex}` : undefined}
        aria-label={ariaLabel || label}
        aria-disabled={disabled || undefined}
        title={title}
        disabled={disabled}
        onClick={() => !disabled && setOpen((was) => !was)}
        onKeyDown={onKeyDown}
        style={fieldStyle}
      >
        <span
          style={{
            flex: 1,
            minWidth: 0,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
            color: current ? palette.field.color : palette.placeholder,
          }}
        >
          {current ? current.label : placeholder}
        </span>
        <Chevron color={palette.chevron} open={open} />
      </button>
      {menu}
    </div>
  );
}

function Chevron({ color, open, style }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      style={{ flexShrink: 0, transition: "transform 150ms", transform: open ? "rotate(180deg)" : "none", ...style }}
    >
      <path d="M6 9l6 6 6-6" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Tick({ color }) {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M5 13l4 4L19 7" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
