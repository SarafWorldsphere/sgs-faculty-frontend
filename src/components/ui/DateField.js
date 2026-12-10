"use client";

/**
 * The one date field for the faculty module.
 *
 * Replaces <input type="date">, which had a worse problem than the arrow on
 * the native select: **it shows the date in the browser's locale, not the
 * school's**. A teacher whose browser is set to en-US reads 03/04/2026 as
 * 3 April where the next teacher reads it as 4 March, and nothing on screen
 * says which. For an attendance or marks date that is a data problem, not a
 * styling one. This always shows dd/mm/yyyy, on every machine.
 *
 * The value handed in and out is always ISO yyyy-mm-dd, which is what the
 * APIs already take, so call sites did not have to change their state.
 *
 * Typing still works. Teachers entering a date on every row are faster with a
 * keyboard than with a calendar, so this is a text field that happens to have
 * a calendar, not a button that forces the mouse.
 *
 * Like Select: the native control on touch, because the OS date wheel beats
 * any web calendar on a phone; the calendar in a portal, so an overflow
 * parent cannot clip it; Escape closes and focus returns.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { panelStyle, useCoarsePointer, useDismissOnOutside, usePopoverAnchor } from "@/components/ui/popover";

const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"];
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const pad = (n) => String(n).padStart(2, "0");

/** ISO yyyy-mm-dd → {y, m, d}, or null. Deliberately strict. */
export function parseISO(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || "").trim());
  if (!match) return null;
  const [, y, m, d] = match.map(Number);
  if (m < 1 || m > 12) return null;
  const last = new Date(y, m, 0).getDate();
  if (d < 1 || d > last) return null;
  return { y, m, d };
}

/** ISO → dd/mm/yyyy for display. Empty in, empty out. */
export function formatDisplay(iso) {
  const parts = parseISO(iso);
  return parts ? `${pad(parts.d)}/${pad(parts.m)}/${parts.y}` : "";
}

/**
 * What a teacher typed → ISO, or "" if it isn't a date yet.
 *
 * Accepts / - and . as separators. Day first, always: this field says
 * dd/mm/yyyy on it, so reading it any other way would contradict its own
 * label.
 *
 * `allowShortYear` is off while someone is still typing, and that is not a
 * detail. Typing "20/11/2026" passes through "20/11/20" on the way, and a
 * two-digit year would read that as **2020** and store it — the field then
 * holds a date six years out from the one being typed, having looked right
 * the whole time. So a short year is only honoured once the field is left or
 * Enter is pressed, which is when "3/4/26" is genuinely finished.
 */
export function parseTyped(text, { allowShortYear = true } = {}) {
  const match = /^\s*(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2}|\d{4})\s*$/.exec(String(text || ""));
  if (!match) return "";
  const day = Number(match[1]);
  const month = Number(match[2]);
  let year = Number(match[3]);
  if (match[3].length === 2) {
    if (!allowShortYear) return "";
    year += year >= 70 ? 1900 : 2000;
  }
  const iso = `${year}-${pad(month)}-${pad(day)}`;
  return parseISO(iso) ? iso : "";
}

/** Day grid for a month, padded to whole weeks starting Sunday. */
export function monthGrid(year, month) {
  const first = new Date(year, month - 1, 1);
  const lead = first.getDay();
  const days = new Date(year, month, 0).getDate();
  const cells = [];
  for (let i = 0; i < lead; i += 1) cells.push(null);
  for (let d = 1; d <= days; d += 1) cells.push(`${year}-${pad(month)}-${pad(d)}`);
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

export function todayISO() {
  const now = new Date();
  // Not toISOString(): that is UTC, and in India it is still yesterday
  // until 05:30 IST.
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function shift(iso, days) {
  const parts = parseISO(iso);
  if (!parts) return iso;
  const d = new Date(parts.y, parts.m - 1, parts.d + days);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const TONES = {
  light: {
    field: { background: "#FFFFFF", borderWidth: "1.5px", borderStyle: "solid", borderColor: "#E2E8F0", color: "#0F172A" },
    fieldOpen: { borderColor: "#7F77DD", boxShadow: "0 0 0 3px rgba(127,119,221,0.15)" },
    icon: "#64748B",
    placeholder: "#94A3B8",
    panel: { background: "#FFFFFF", border: "1px solid #E2E8F0", boxShadow: "0 12px 28px rgba(15,23,42,0.14)" },
    text: "#0F172A",
    muted: "#94A3B8",
    selectedBg: "#4F46E5",
    selectedText: "#FFFFFF",
    todayRing: "#7F77DD",
    hoverBg: "#F1F5F9",
    divider: "#E2E8F0",
  },
  dark: {
    field: { background: "rgba(255,255,255,0.06)", borderWidth: "1.5px", borderStyle: "solid", borderColor: "rgba(255,255,255,0.14)", color: "#E8EAF6" },
    fieldOpen: { borderColor: "#7F77DD", boxShadow: "0 0 0 3px rgba(127,119,221,0.25)" },
    icon: "#8B8FB8",
    placeholder: "#6F74A0",
    panel: { background: "#1C1F45", border: "1px solid rgba(255,255,255,0.14)", boxShadow: "0 12px 28px rgba(0,0,0,0.45)" },
    text: "#E8EAF6",
    muted: "#6F74A0",
    selectedBg: "#7F77DD",
    selectedText: "#FFFFFF",
    todayRing: "#AFA9EC",
    hoverBg: "rgba(255,255,255,0.07)",
    divider: "rgba(255,255,255,0.10)",
  },
};

/** See Select: a shorthand border beside a borderColor makes React complain. */
function splitBorder(style) {
  if (!style || !style.border) return style;
  const { border, ...rest } = style;
  const match = String(border).match(/^\s*(\S+)\s+(\S+)\s+(.+?)\s*$/);
  if (!match) return style;
  return { ...rest, borderWidth: match[1], borderStyle: match[2], borderColor: match[3] };
}

export default function DateField({
  value,
  onChange,
  min,
  max,
  holidays,
  disabled = false,
  // Some fields are a day the screen is *about* — the day being marked, the
  // date of an assessment — and an empty one is not a state they can work in.
  // Those pass clearable={false} so the calendar offers no way into it.
  clearable = true,
  placeholder = "dd/mm/yyyy",
  tone = "light",
  id,
  name,
  title,
  className = "",
  style,
  "aria-label": ariaLabel,
}) {
  const palette = TONES[tone] || TONES.light;
  const coarse = useCoarsePointer();

  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [cursor, setCursor] = useState(value || todayISO());

  const wrapRef = useRef(null);
  const panelRef = useRef(null);
  const inputRef = useRef(null);

  const { rect, flipped } = usePopoverAnchor(wrapRef, open, { preferredWidth: 280, minHeight: 320 });
  useDismissOnOutside([wrapRef, panelRef], open, () => setOpen(false));

  const closed = useMemo(() => formatDisplay(value), [value]);
  const shown = typed !== "" ? typed : closed;

  const holidaySet = useMemo(() => new Set(holidays || []), [holidays]);

  const outOfRange = useCallback(
    (iso) => Boolean((min && iso < min) || (max && iso > max)),
    [min, max]
  );

  // The cursor follows the value while the calendar is shut, so reopening
  // lands on the month being looked at rather than wherever it was left.
  useEffect(() => {
    // Keep the calendar cursor aligned with the controlled date.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!open) setCursor(value || todayISO());
  }, [open, value]);

  const commit = useCallback(
    (iso) => {
      if (!iso || outOfRange(iso) || holidaySet.has(iso)) return;
      onChange?.(iso);
      setTyped("");
      setOpen(false);
      inputRef.current?.focus();
    },
    [onChange, outOfRange, holidaySet]
  );

  const onTyped = (text) => {
    setTyped(text);
    if (text.trim() === "") {
      if (clearable) onChange?.("");
      return;
    }
    const iso = parseTyped(text, { allowShortYear: false });
    // Only report a complete, in-range date. Half-typed text is not an edit.
    if (iso && !outOfRange(iso)) {
      onChange?.(iso);
      setCursor(iso);
    }
  };

  const onBlurInput = () => {
    // A short year is finished now, so take it if it is one.
    const finished = parseTyped(typed, { allowShortYear: true });
    if (finished && !outOfRange(finished) && !holidaySet.has(finished)) onChange?.(finished);
    // Then whatever is in the box settles back to the stored value, so a typo
    // cannot be left sitting there looking like it was accepted.
    setTyped("");
  };

  const onKeyDown = (event) => {
    if (disabled) return;

    if (!open) {
      if (event.key === "ArrowDown" && (event.altKey || event.metaKey)) {
        event.preventDefault();
        setOpen(true);
      }
      return;
    }

    switch (event.key) {
      case "Escape":
        event.preventDefault();
        setOpen(false);
        inputRef.current?.focus();
        return;
      case "ArrowLeft":
        event.preventDefault();
        setCursor((at) => shift(at, -1));
        return;
      case "ArrowRight":
        event.preventDefault();
        setCursor((at) => shift(at, 1));
        return;
      case "ArrowUp":
        event.preventDefault();
        setCursor((at) => shift(at, -7));
        return;
      case "ArrowDown":
        event.preventDefault();
        setCursor((at) => shift(at, 7));
        return;
      case "Enter":
        event.preventDefault();
        commit(cursor);
        return;
      default:
        break;
    }
  };

  const fieldStyle = {
    height: 42,
    padding: "0 10px 0 12px",
    borderRadius: 10,
    fontSize: 13,
    width: "100%",
    boxSizing: "border-box",
    display: "flex",
    alignItems: "center",
    gap: 8,
    opacity: disabled ? 0.5 : 1,
    transition: "border-color 150ms, box-shadow 150ms",
    ...palette.field,
    ...splitBorder(style),
    ...(open ? palette.fieldOpen : null),
  };

  // Touch: the browser's own control, so the OS date wheel opens.
  if (coarse) {
    return (
      <div className={className} style={{ width: "100%" }}>
        <input
          type="date"
          id={id}
          name={name}
          title={title}
          aria-label={ariaLabel}
          value={value || ""}
          min={min}
          max={max}
          disabled={disabled}
          onChange={(event) => onChange?.(event.target.value)}
          style={{ ...fieldStyle, display: "block" }}
        />
      </div>
    );
  }

  const parts = parseISO(cursor) || parseISO(todayISO());
  const cells = monthGrid(parts.y, parts.m);

  const step = (months) => {
    const d = new Date(parts.y, parts.m - 1 + months, 1);
    setCursor(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-01`);
  };

  const panel = open && rect && typeof document !== "undefined"
    ? createPortal(
        <div ref={panelRef} role="dialog" aria-label="Choose a date" style={panelStyle({ rect, flipped, palette: palette.panel, maxHeight: 380 })}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "10px 12px", borderBottom: `1px solid ${palette.divider}` }}>
            <button type="button" onClick={() => step(-1)} aria-label="Previous month"
              style={{ border: "none", background: "transparent", cursor: "pointer", color: palette.icon, fontSize: 16, lineHeight: 1, padding: 4 }}>‹</button>
            <span style={{ fontSize: 13, fontWeight: 500, color: palette.text }}>
              {MONTHS[parts.m - 1]} {parts.y}
            </span>
            <button type="button" onClick={() => step(1)} aria-label="Next month"
              style={{ border: "none", background: "transparent", cursor: "pointer", color: palette.icon, fontSize: 16, lineHeight: 1, padding: 4 }}>›</button>
          </div>

          <div style={{ padding: 8 }}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 2, marginBottom: 4 }}>
              {WEEKDAYS.map((day, index) => (
                <div key={index} style={{ textAlign: "center", fontSize: 11, color: palette.muted, padding: "4px 0" }}>{day}</div>
              ))}
            </div>

            <div role="grid" style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 2 }}>
              {cells.map((iso, index) => {
                if (!iso) return <div key={`pad-${index}`} />;
                const day = Number(iso.slice(8));
                const isSelected = iso === value;
                const isCursor = iso === cursor;
                const isToday = iso === todayISO();
                const blocked = outOfRange(iso) || holidaySet.has(iso);
                return (
                  <button
                    key={iso}
                    type="button"
                    role="gridcell"
                    aria-label={`${day} ${MONTHS[parts.m - 1]} ${parts.y}`}
                    aria-selected={isSelected}
                    aria-disabled={blocked || undefined}
                    disabled={blocked}
                    title={holidaySet.has(iso) ? "School holiday" : undefined}
                    onClick={() => commit(iso)}
                    onMouseEnter={() => !blocked && setCursor(iso)}
                    style={{
                      height: 32,
                      borderRadius: 7,
                      fontSize: 12,
                      cursor: blocked ? "not-allowed" : "pointer",
                      opacity: blocked ? 0.3 : 1,
                      border: isCursor && !isSelected ? `1px solid ${palette.todayRing}` : "1px solid transparent",
                      background: isSelected ? palette.selectedBg : isCursor ? palette.hoverBg : "transparent",
                      color: isSelected ? palette.selectedText : palette.text,
                      fontWeight: isToday ? 600 : 400,
                      textDecoration: isToday && !isSelected ? "underline" : "none",
                    }}
                  >
                    {day}
                  </button>
                );
              })}
            </div>
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", padding: "8px 12px", borderTop: `1px solid ${palette.divider}` }}>
            {clearable ? (
              <button type="button" onClick={() => { onChange?.(""); setTyped(""); setOpen(false); }}
                style={{ border: "none", background: "transparent", cursor: "pointer", color: palette.muted, fontSize: 12 }}>Clear</button>
            ) : <span />}
            <button type="button" onClick={() => commit(todayISO())} disabled={outOfRange(todayISO())}
              style={{ border: "none", background: "transparent", cursor: outOfRange(todayISO()) ? "not-allowed" : "pointer", color: outOfRange(todayISO()) ? palette.muted : palette.todayRing, fontSize: 12 }}>Today</button>
          </div>
        </div>,
        document.body
      )
    : null;

  return (
    // The key handler sits on the wrapper, not on the text box. Opening the
    // calendar with the icon leaves focus on the icon, and Escape pressed
    // there has to close it too. React events bubble through the portal's
    // React parent, so this also catches keys pressed inside the panel.
    <div className={className} ref={wrapRef} style={{ width: "100%" }} onKeyDown={onKeyDown}>
      <div style={fieldStyle}>
        <input
          ref={inputRef}
          id={id}
          name={name}
          title={title}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          aria-label={ariaLabel}
          disabled={disabled}
          placeholder={placeholder}
          value={shown}
          onChange={(event) => onTyped(event.target.value)}
          onBlur={onBlurInput}
          style={{
            flex: 1,
            minWidth: 0,
            border: "none",
            outline: "none",
            background: "transparent",
            fontSize: 13,
            // See Select: fieldStyle.color so a caller's own `color` wins.
            // palette.field.color here painted the typed date in the light
            // tone's near-black on a dark field, leaving it unreadable.
            color: fieldStyle.color,
            padding: 0,
          }}
        />
        <button
          type="button"
          aria-label={open ? "Close the calendar" : "Open the calendar"}
          aria-haspopup="dialog"
          aria-expanded={open}
          disabled={disabled}
          onClick={() => {
            if (disabled) return;
            setOpen((was) => !was);
            inputRef.current?.focus();
          }}
          style={{ border: "none", background: "transparent", cursor: disabled ? "not-allowed" : "pointer", color: palette.icon, display: "flex", padding: 2 }}
        >
          <CalendarIcon />
        </button>
      </div>
      {panel}
    </div>
  );
}

function CalendarIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="3" y="5" width="18" height="16" rx="2" stroke="currentColor" strokeWidth="1.8" />
      <path d="M3 10h18M8 3v4M16 3v4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}
