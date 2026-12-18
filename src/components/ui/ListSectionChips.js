"use client";

/**
 * Section chips for a list of tests or assignments.
 *
 * Each item carries `sections` — the sections of the students it was given to
 * (a test can be taken by one section on its own day). A chip keeps the items
 * that include that section. Hidden when the items span fewer than two
 * sections, so a single-section teacher sees nothing extra.
 */
export default function ListSectionChips({ items, value, onChange, noun = "tests" }) {
  const sections = [...new Set(items.flatMap((item) => item.sections || []))].sort();
  if (sections.length <= 1) return null;

  const countFor = (section) =>
    items.filter((item) => (item.sections || []).includes(section)).length;
  // The number is how many items include the section, so a test taken by A
  // and B counts under both — "· N tests" keeps it from reading as students.
  const options = [{ value: "", label: `All · ${items.length} ${noun}` }].concat(
    sections.map((section) => ({ value: section, label: `Section ${section} · ${countFor(section)} ${noun}` }))
  );

  return (
    <div className="flex items-center gap-2 flex-wrap" role="group" aria-label="Filter by section">
      <span className="text-xs font-semibold" style={{ color: "#64748B" }}>Section:</span>
      {options.map((option) => {
        const active = value === option.value;
        return (
          <button
            key={option.value || "all"}
            type="button"
            onClick={() => onChange(option.value)}
            aria-pressed={active}
            className="px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer transition-all"
            style={{
              background: active ? "#6366F1" : "#EEF2FF",
              color: active ? "white" : "#6366F1",
              border: `1px solid ${active ? "#6366F1" : "transparent"}`,
            }}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/** True when `item` belongs to `section`; "" (All) keeps everything. */
export const inSection = (item, section) =>
  !section || (item.sections || []).includes(section);
