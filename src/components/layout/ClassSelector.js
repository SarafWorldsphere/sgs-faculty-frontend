"use client";

/**
 * Which class the teacher is working in.
 *
 * Renders nothing for a teacher with one class — which is most of them — so the
 * header looks exactly as it did. Teachers who take several classes get a
 * dropdown, and everything on the page follows it: roll, reports, assignments,
 * parent notifications.
 *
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

  return (
    <label className="flex items-center gap-1.5">
      <span className="sr-only">Class</span>
      <Select
        value={activeClassId ?? ""}
        onChange={switchClass}
        options={classes.map((option) => ({
          value: option.class_id,
          label: `${label(option)}${option.is_primary ? " ★" : ""}`,
        }))}
        className="text-xs font-medium rounded-full"
        size="sm"
        tone="pill"
        style={{
          background: "#EEF2FF",
          color: "#4F46E5",
          border: "1px solid #DDD6FE",
        }}
        title="Switch class"
        aria-label="Switch class"
      />
    </label>
  );
}
