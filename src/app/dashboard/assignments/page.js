"use client";

/**
 * Assignments — every assignment of the selected class in one place.
 *
 * Until this page the dashboard's Due Date and Completion alert cards were the
 * only screen for assignments, and the "Assignment" filter on Assessments
 * read the tests table, so it always said 0. This lists them with their due
 * state, how many were submitted and how many of those the teacher has
 * reviewed; a row opens the same submissions view the dashboard cards open.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import SubmissionsModal from "@/components/assignments/SubmissionsModal";
import Pagination from "@/components/ui/Pagination";
import ListSectionChips, { inSection } from "@/components/ui/ListSectionChips";
import { withClass } from "@/lib/activeClass";

const API = process.env.NEXT_PUBLIC_API_BASE_URL;
const PER_PAGE = 12;
const SOON_DAYS = 7;

const CARD = {
  border: "1px solid rgba(99,102,241,0.08)",
  boxShadow: "0 1px 3px rgba(99,102,241,0.04)",
};

/** Whole days from today to the due date; negative once it has passed.
 *  Compared as calendar dates, so an assignment due today is 0 all day. */
function daysUntil(dueDate) {
  if (!dueDate) return null;
  const [y, m, d] = String(dueDate).slice(0, 10).split("-").map(Number);
  const due = new Date(y, m - 1, d);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((due - today) / 86_400_000);
}

function formatDue(dueDate) {
  if (!dueDate) return "No due date";
  const [y, m, d] = String(dueDate).slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

/** Submissions the teacher has not yet marked or given feedback on. */
const needsReview = (a) => a.submitted > a.reviewed;

/** completed | overdue | soon | later | none — one state per assignment. */
function stateOf(a) {
  if (a.total > 0 && a.submitted >= a.total) return "completed";
  const days = daysUntil(a.dueDate);
  if (days === null) return "none";
  if (days < 0) return "overdue";
  if (days <= SOON_DAYS) return "soon";
  return "later";
}

function DueBadge({ a }) {
  const state = stateOf(a);
  const days = daysUntil(a.dueDate);
  const [label, bg, color] =
    state === "completed" ? ["All submitted ✓", "#ECFDF5", "#10B981"]
    : state === "overdue" ? ["Overdue", "#FEF2F2", "#EF4444"]
    : days === 0          ? ["Due today", "#FFF7ED", "#EA580C"]
    : days === 1          ? ["Due tomorrow", "#FFFBEB", "#D97706"]
    : state === "soon" || state === "later" ? [`In ${days} days`, "#F1F5F9", "#64748B"]
    : ["No due date", "#F1F5F9", "#94A3B8"];
  return (
    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap"
      style={{ background: bg, color }}>
      {label}
    </span>
  );
}

const FILTERS = [
  { value: "all",       label: "All" },
  { value: "overdue",   label: "Overdue" },
  { value: "soon",      label: "Due soon" },
  { value: "toReview",  label: "To review" },
  { value: "completed", label: "Completed" },
];

async function fetchAssignments() {
  const token = localStorage.getItem("swais_faculty_token");
  if (!token) throw new Error("Session expired. Please log in again.");
  const r = await fetch(withClass(`${API}/api/v1/assignments`), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!r.ok) {
    const b = await r.json().catch(() => ({}));
    throw new Error(b.detail || `Error ${r.status}`);
  }
  const d = await r.json();
  return (d.assignments || []).map((a) => ({
    id: a.assignment_id,
    title: a.title || "Untitled",
    subject: a.subject || "",
    chapter: a.chapter_name || "",
    dueDate: a.due_date,
    submitted: a.submitted_count || 0,
    reviewed: a.reviewed_count || 0,
    total: a.total_students || 0,
    sections: a.sections || [],
  }));
}

export default function AssignmentsPage() {
  const [assignments, setAssignments] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("all");
  const [subject, setSubject] = useState("all");
  const [section, setSection] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(null);

  // State is only set once the request settles — never synchronously from the
  // effect that starts it.
  const load = useCallback(() => {
    fetchAssignments()
      .then((list) => { setError(""); setAssignments(list); })
      .catch((err) => setError(err?.message || "Unable to load assignments."))
      .finally(() => setIsLoading(false));
  }, []);

  useEffect(() => { load(); }, [load]);

  const subjects = useMemo(
    () => [...new Set(assignments.map((a) => a.subject).filter(Boolean))].sort(),
    [assignments]
  );

  const counts = useMemo(() => {
    // toReview counts assignments for the chip; pendingReviews counts papers
    // for the tile.
    const c = { all: assignments.length, overdue: 0, soon: 0, completed: 0, toReview: 0, pendingReviews: 0 };
    assignments.forEach((a) => {
      const s = stateOf(a);
      if (c[s] !== undefined) c[s] += 1;
      if (needsReview(a)) c.toReview += 1;
      c.pendingReviews += Math.max(0, a.submitted - a.reviewed);
    });
    return c;
  }, [assignments]);

  // Work still open first, soonest due at the top; finished ones after it.
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return assignments
      .filter((a) => filter === "all"
        || (filter === "toReview" ? needsReview(a) : stateOf(a) === filter))
      .filter((a) => subject === "all" || a.subject === subject)
      .filter((a) => inSection(a, section))
      .filter((a) => !q || a.title.toLowerCase().includes(q) || a.chapter.toLowerCase().includes(q))
      .sort((a, b) => {
        const doneA = stateOf(a) === "completed", doneB = stateOf(b) === "completed";
        if (doneA !== doneB) return doneA ? 1 : -1;
        const da = daysUntil(a.dueDate), db = daysUntil(b.dueDate);
        if (da === null) return db === null ? 0 : 1;
        if (db === null) return -1;
        return da - db;
      });
  }, [assignments, filter, subject, section, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PER_PAGE));
  const safePage = Math.min(page, totalPages);
  const visible = filtered.slice((safePage - 1) * PER_PAGE, safePage * PER_PAGE);

  const tiles = [
    { label: "Assignments",         value: counts.all,      color: "#6366F1" },
    { label: "Overdue",             value: counts.overdue,  color: "#EF4444" },
    { label: `Due in ${SOON_DAYS} days`, value: counts.soon, color: "#D97706" },
    { label: "Waiting for review",  value: counts.pendingReviews, color: "#10B981" },
  ];

  return (
    <div className="max-w-7xl mx-auto space-y-6 animate-fade-in">
      <div>
        <h1 className="text-2xl font-bold" style={{ color: "#F1F5F9", fontFamily: "var(--font-space-grotesk)" }}>
          Assignments
        </h1>
        <p className="text-sm mt-0.5" style={{ color: "#94A3B8" }}>
          Click an assignment to see who submitted, open their work and give marks.
        </p>
      </div>

      {error && (
        <div className="bg-white rounded-2xl p-4 text-sm" style={{ ...CARD, color: "#EF4444" }}>{error}</div>
      )}

      {!isLoading && !error && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {tiles.map((t) => (
            <div key={t.label} className="bg-white rounded-2xl p-4" style={CARD}>
              <p className="text-2xl font-bold leading-none" style={{ color: t.color }}>{t.value}</p>
              <p className="text-xs mt-1" style={{ color: "#94A3B8" }}>{t.label}</p>
            </div>
          ))}
        </div>
      )}

      {!isLoading && !error && assignments.length > 0 && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {FILTERS.map((f) => {
              const on = filter === f.value;
              return (
                <button key={f.value} type="button"
                  onClick={() => { setFilter(f.value); setPage(1); }}
                  className="px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer transition-all"
                  style={{ background: on ? "#6366F1" : "#EEF2FF", color: on ? "white" : "#6366F1" }}>
                  {f.label} <span style={{ opacity: 0.7 }}>· {counts[f.value]}</span>
                </button>
              );
            })}
            <input
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Search title or chapter…"
              aria-label="Search assignments"
              className="ml-auto w-full sm:w-64 px-3 py-1.5 text-sm rounded-xl focus:outline-none"
              style={{ border: "1.5px solid #E2E8F0", background: "white", color: "#0F172A" }}
            />
          </div>

          <ListSectionChips
            noun="assignments"
            items={assignments}
            value={section}
            onChange={(next) => { setSection(next); setPage(1); }}
          />

          {subjects.length > 1 && (
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-semibold" style={{ color: "#64748B" }}>Subject:</span>
              {["all", ...subjects].map((s) => {
                const on = subject === s;
                return (
                  <button key={s} type="button"
                    onClick={() => { setSubject(s); setPage(1); }}
                    className="px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer transition-all"
                    style={{ background: on ? "#6366F1" : "#EEF2FF", color: on ? "white" : "#6366F1" }}>
                    {s === "all" ? "All Subjects" : s}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      <div className="bg-white rounded-2xl overflow-hidden" style={CARD}>
        {isLoading ? (
          <div className="p-6 space-y-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-14 rounded-xl animate-pulse" style={{ background: "#F1F5F9" }} />
            ))}
          </div>
        ) : !error && assignments.length === 0 ? (
          <p className="text-sm text-center py-12" style={{ color: "#94A3B8" }}>
            No assignments for this class yet.
          </p>
        ) : !error && filtered.length === 0 ? (
          <p className="text-sm text-center py-12" style={{ color: "#94A3B8" }}>
            No assignments match this filter.
          </p>
        ) : !error && (
          <>
            <div className="hidden md:grid grid-cols-12 gap-3 px-5 py-3 text-[11px] font-semibold uppercase tracking-wide"
              style={{ color: "#94A3B8", borderBottom: "1px solid #F1F5F9" }}>
              <span className="col-span-4">Assignment</span>
              <span className="col-span-2">Subject</span>
              <span className="col-span-2">Due</span>
              <span className="col-span-3">Submitted</span>
              <span className="col-span-1 text-right">Reviewed</span>
            </div>
            {visible.map((a) => {
              const pct = a.total ? Math.round((a.submitted / a.total) * 100) : 0;
              const done = stateOf(a) === "completed";
              return (
                <div key={a.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setOpen(a)}
                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setOpen(a); } }}
                  title="View submissions"
                  className="grid grid-cols-12 gap-3 items-center px-5 py-3.5 cursor-pointer transition-colors hover:bg-slate-50"
                  style={{ borderBottom: "1px solid #F1F5F9" }}>
                  <div className="col-span-12 md:col-span-4 min-w-0">
                    <p className="text-sm font-semibold truncate" style={{ color: "#0F172A" }}>{a.title}</p>
                    {a.chapter && (
                      <p className="text-xs truncate mt-0.5" style={{ color: "#94A3B8" }}>{a.chapter}</p>
                    )}
                  </div>
                  <span className="col-span-6 md:col-span-2 text-xs truncate" style={{ color: "#64748B" }}>
                    {a.subject || "—"}
                  </span>
                  <div className="col-span-6 md:col-span-2 flex flex-col items-end md:items-start gap-1">
                    <span className="text-xs" style={{ color: "#64748B" }}>{formatDue(a.dueDate)}</span>
                    <DueBadge a={a} />
                  </div>
                  <div className="col-span-9 md:col-span-3 flex items-center gap-2">
                    <div className="flex-1 h-1.5 rounded-full overflow-hidden" style={{ background: "#EEF2FF" }}>
                      <div className="h-full rounded-full"
                        style={{ width: `${pct}%`, background: done ? "#10B981" : "linear-gradient(90deg,#6366F1,#8B5CF6)" }} />
                    </div>
                    <span className="text-xs font-bold shrink-0" style={{ color: done ? "#10B981" : "#6366F1" }}>
                      {a.submitted}/{a.total}
                    </span>
                  </div>
                  <span className="col-span-3 md:col-span-1 text-xs font-semibold text-right"
                    style={{ color: a.submitted && a.reviewed >= a.submitted ? "#10B981" : "#64748B" }}
                    title="Submissions you have marked or given feedback on">
                    {a.reviewed}/{a.submitted}
                  </span>
                </div>
              );
            })}
            <Pagination
              page={safePage}
              totalPages={totalPages}
              total={filtered.length}
              perPage={PER_PAGE}
              onChange={setPage}
              noun="assignments"
            />
          </>
        )}
      </div>

      {open && (
        <SubmissionsModal
          assignmentId={open.id}
          title={open.title}
          // Marks given in the modal change the reviewed count; reload so the
          // row says so without a page refresh.
          onClose={() => { setOpen(null); load(); }}
        />
      )}
    </div>
  );
}
