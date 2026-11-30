"use client";

/**
 * Which class the teacher is working in.
 *
 * Renders nothing for a teacher with one class — which is most of them — so the
 * header looks exactly as it did. Teachers who take several classes get a
 * dropdown, and everything on the page follows it: roll, reports, assignments,
 * parent notifications.
 *
 * This used to be a native <select>, for two reasons: it was keyboard and
 * screen-reader correct for free, and it could not be clipped by a parent's
 * overflow. The shared Select keeps both — it implements the combobox
 * keyboard and ARIA behaviour, and it renders its list in a portal, so the
 * header's overflow cannot cut it off.
 */

import { useAuth } from "@/context/AuthContext";
import Select from "@/components/ui/Select";

function label(option) {
  const sections = option.sections?.length ? ` – ${option.sections.join("/")}` : "";
  return `${option.class_name || `Class ${option.class_id}`}${sections}`;
}

export default function ClassSelector() {
  const { classes, activeClassId, switchClass } = useAuth();

  if (!classes || classes.length < 2) return null;

  const primary = classes.filter((o) => o.is_primary);
  const others  = classes.filter((o) => !o.is_primary);

  // The teacher's own class is separated into its own group rather than
  // marked with a star: a group heading is read out by screen readers and
  // says in words what a colour would only imply.
  const options = [
    ...primary.map((option) => ({ value: option.class_id, label: label(option), group: "Your class" })),
    ...others.map((option) => ({
      value: option.class_id,
      label: label(option),
      group: primary.length ? "Also teaching" : "Classes",
    })),
  ];

  return (
    <div className="flex items-center gap-1.5">
      <span className="sr-only">Class</span>
      <Select
        value={activeClassId ?? ""}
        onChange={switchClass}
        options={options}
        tone="pill"
        size="pill"
        aria-label="Class"
        title="Switch class"
        placeholder="Select class"
        menuWidth={220}
        style={{ width: "auto", minWidth: 120 }}
      />
    </div>
  );
}
