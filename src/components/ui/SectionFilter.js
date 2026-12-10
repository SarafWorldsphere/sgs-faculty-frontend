"use client";

import Select from "@/components/ui/Select";

export default function SectionFilter({
  students,
  value,
  onChange,
  enteredBySection,
}) {
  const sections = [...new Set(
    students.map((student) => (student.section || "").trim()).filter(Boolean)
  )].sort();

  if (sections.length <= 1) return null;

  const countFor = (section) => section
    ? students.filter((student) => (student.section || "").trim() === section).length
    : students.length;
  const labelFor = (section) => {
    const total = countFor(section);
    const entered = enteredBySection?.[section];
    const name = section ? `Section ${section}` : "All";
    return enteredBySection
      ? `${name} (${entered ?? 0}/${total} entered)`
      : `${name} (${total})`;
  };
  const options = [
    { value: "", label: labelFor("") },
    ...sections.map((section) => ({ value: section, label: labelFor(section) })),
  ];

  return (
    <div className="flex items-center gap-2 flex-wrap" role="group" aria-label="Filter by section">
      {sections.length > 4 ? (
        <Select
          value={value}
          onChange={onChange}
          options={options}
          tone="pill"
          size="sm"
          aria-label="Filter by section"
        />
      ) : options.map((option) => {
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
