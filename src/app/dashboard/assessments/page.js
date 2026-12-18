"use client";

import { useState, useEffect, useMemo } from "react";
import { fetchMonthlyMarks } from "@/lib/api";
import { withClass } from "@/lib/activeClass";
import Pagination from "@/components/ui/Pagination";
import SectionFilter from "@/components/ui/SectionFilter";
import ListSectionChips, { inSection } from "@/components/ui/ListSectionChips";
import Select from "@/components/ui/Select";

const API = process.env.NEXT_PUBLIC_API_BASE_URL;
const PER_PAGE = 12;

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
                     "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-11" -> "Nov 2026" */
function monthLabel(value) {
  const [y, m] = String(value || "").split("-");
  const name = MONTH_NAMES[Number(m) - 1];
  return name ? `${name} ${y}` : value;
}

/** The last 12 months, newest first — enough to cover a school year's reporting. */
function recentMonths(count = 12) {
  const out = [];
  const d = new Date();
  for (let i = 0; i < count; i++) {
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
    d.setMonth(d.getMonth() - 1);
  }
  return out;
}

const TYPE_CONFIG = {
  quiz:       { label: "Quiz",       bg: "#F5F3FF", color: "#8B5CF6", dot: "#8B5CF6" },
  test:       { label: "Test",       bg: "#EEF2FF", color: "#6366F1", dot: "#6366F1" },
  exam:       { label: "Exam",       bg: "#FEF2F2", color: "#EF4444", dot: "#EF4444" },
  assignment: { label: "Assignment", bg: "#FFFBEB", color: "#D97706", dot: "#F59E0B" },
};

const GRADE_STYLE = {
  "A+": { color: "#10B981", bg: "#ECFDF5", band: "#10B981" },
  "A":  { color: "#10B981", bg: "#ECFDF5", band: "#34D399" },
  "B":  { color: "#6366F1", bg: "#EEF2FF", band: "#818CF8" },
  "C":  { color: "#F59E0B", bg: "#FFFBEB", band: "#FBBF24" },
  "D":  { color: "#EF4444", bg: "#FEF2F2", band: "#F87171" },
  "—":  { color: "#94A3B8", bg: "#F8FAFC", band: "#CBD5E1" },
};

function getGrade(pct) {
  if (pct === null || pct === undefined) return "—";
  if (pct >= 90) return "A+";
  if (pct >= 75) return "A";
  if (pct >= 60) return "B";
  if (pct >= 45) return "C";
  return "D";
}

/* ── Distribution Bar ─────────────────────────────────────────── */
function DistBar({ dist, total }) {
  const order = ["A+", "A", "B", "C", "D"];
  const safeTotal = total || 1;
  return (
    <div className="flex h-2 rounded-full overflow-hidden" style={{ background: "#F1F5F9" }}>
      {order.map(g => {
        const count = dist[g] || 0;
        if (!count) return null;
        const pct = (count / safeTotal) * 100;
        return (
          <div key={g} title={`${g}: ${count}`}
            className="h-full transition-all"
            style={{ width: `${pct}%`, background: GRADE_STYLE[g].band }} />
        );
      })}
    </div>
  );
}

/* ── Average Pill ─────────────────────────────────────────────── */
function AvgPill({ avg, max }) {
  if (avg == null) return <span className="text-xs" style={{ color: "#94A3B8" }}>No avg yet</span>;
  const pct = max ? Math.round((avg / max) * 100) : 0;
  const grade = getGrade(pct);
  const gs = GRADE_STYLE[grade];
  return (
    <div className="flex items-center gap-1.5">
      <div className="w-1.5 h-1.5 rounded-full" style={{ background: gs.band }} />
      <span className="text-xs font-bold" style={{ color: gs.color }}>{avg} / {max}</span>
      <span className="text-[10px] font-semibold" style={{ color: gs.color, opacity: 0.7 }}>· {pct}%</span>
    </div>
  );
}

/* ── Result Drawer (with star, at-risk, distribution) ─────────── */
/** 42.400000000000006 -> 42.4. Totals are sums of decimal marks, and float
 *  addition leaves digits nobody entered. */
const round2 = (n) => Math.round(Number(n) * 100) / 100;

/**
 * One student's mark on one test, edited in place in the student-wise view.
 *
 * Saved through the same correction endpoint as the per-test panel, sending
 * only this student, so nothing else on the test is touched. Mounted only
 * while editing, so its draft starts from the saved value every time.
 */
function MarkEditor({ assessment, studentId, cell, onDone, onSaved }) {
  const max = Number(assessment.max_marks);
  const [marks, setMarks] = useState(
    cell && cell.marks_obtained !== null && cell.marks_obtained !== undefined && !cell.is_absent
      ? String(cell.marks_obtained) : ""
  );
  const [absent, setAbsent] = useState(!!cell?.is_absent);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  const value = parseFloat(marks);
  const bad = !absent && marks !== "" && (Number.isNaN(value) || value < 0 || value > max);

  async function save() {
    if (bad || saving) return;
    setSaving(true);
    setErr("");
    try {
      const token = localStorage.getItem("swais_faculty_token");
      const res = await fetch(`${API}/api/v1/assessments/${assessment.assessment_id}/marks`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          marks: [{
            student_id: studentId,
            is_absent: absent,
            marks_obtained: absent || marks === "" ? null : value,
          }],
        }),
      });
      if (!res.ok) {
        const b = await res.json().catch(() => ({}));
        throw new Error(typeof b.detail === "string" ? b.detail : `Could not save (HTTP ${res.status})`);
      }
      onSaved?.();
      onDone();
    } catch (e) {
      setErr(e?.message || "Could not save.");
      setSaving(false);
    }
  }

  return (
    <div className="inline-flex flex-col items-center gap-1"
      onKeyDown={(e) => {
        if (e.key === "Enter") { e.preventDefault(); save(); }
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onDone(); }
      }}>
      <div className="inline-flex items-center gap-1">
        <input
          autoFocus
          type="number" min="0" max={max} step="0.5"
          value={marks}
          disabled={saving}
          // Typing a mark means they sat the test; ticking Absent empties the
          // box. Same rule as Marks Entry and the per-test panel.
          onChange={(e) => { setMarks(e.target.value); if (e.target.value !== "") setAbsent(false); }}
          aria-label="Marks"
          className="w-14 px-1.5 py-1 rounded-lg text-right text-sm font-semibold"
          style={{ border: "1px solid", borderColor: bad ? "rgba(239,68,68,0.6)" : "#C7D2FE", color: "#0F172A" }}
        />
        <label className="inline-flex items-center gap-0.5 text-[10px] font-semibold cursor-pointer"
          style={{ color: absent ? "#EF4444" : "#94A3B8" }}>
          <input type="checkbox" checked={absent} disabled={saving}
            onChange={(e) => { setAbsent(e.target.checked); if (e.target.checked) setMarks(""); }} />
          Abs
        </label>
      </div>
      <div className="inline-flex items-center gap-1">
        <button type="button" onClick={save} disabled={bad || saving}
          className="text-[10px] font-bold px-2 py-0.5 rounded-md cursor-pointer"
          style={{ background: bad ? "#E2E8F0" : "#6366F1", color: bad ? "#94A3B8" : "#FFFFFF" }}>
          {saving ? "…" : "Save"}
        </button>
        <button type="button" onClick={onDone} disabled={saving}
          className="text-[10px] font-semibold px-2 py-0.5 rounded-md cursor-pointer"
          style={{ background: "#F1F5F9", color: "#64748B" }}>
          Cancel
        </button>
      </div>
      {(err || bad) && (
        <span className="text-[10px]" style={{ color: "#EF4444" }}>{err || `0 to ${max}`}</span>
      )}
    </div>
  );
}

function ResultDrawer({ assessment, onClose, onSaved }) {
  const [detail, setDetail]   = useState(null);
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState(null);

  // Correcting marks after they are saved. The backend has always accepted
  // this (PUT /assessments/{id}/marks, and it takes only the students that
  // changed) — the drawer was read-only, so a mis-keyed mark could not be
  // fixed from the app at all.
  const [editing,   setEditing]   = useState(false);
  const [drafts,    setDrafts]    = useState({});   // student_id -> { marks, absent }
  const [saving,    setSaving]    = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [section, setSection] = useState("");
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");

  useEffect(() => {
    const token = localStorage.getItem("swais_faculty_token");
    if (!token) {
      setDetail({ ...assessment, results: [] });
      setLoading(false);
      return;
    }
    // withClass, like every other screen. Without the class the backend skips
    // its filter entirely and answers for all of the teacher's classes at once.
    fetch(`${API}${withClass(`/api/v1/assessments/${assessment.assessment_id}`)}`,
      { headers: { Authorization: `Bearer ${token}` } })
      .then(async (r) => {
        if (!r.ok) {
          const b = await r.json().catch(() => ({}));
          throw new Error(b.detail || `Error ${r.status}`);
        }
        return r.json();
      })
      .then(setDetail)
      .catch(() => {
        // API unavailable — show empty results, no mock data
        setDetail({ ...assessment, results: [] });
      })
      .finally(() => setLoading(false));
  }, [assessment.assessment_id]);

  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose?.(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const cfg = TYPE_CONFIG[assessment.assessment_type] || TYPE_CONFIG.test;
  const results = detail?.results || [];
  const sections = [...new Set(
    results.map((result) => (result.section || "").trim()).filter(Boolean)
  )].sort();
  const q = search.trim().toLowerCase();
  const filteredResults = results
    .filter((result) => !section || (result.section || "").trim() === section)
    .filter((result) => !q ||
      (result.student_name || "").toLowerCase().includes(q) ||
      String(result.roll_number || "").toLowerCase().includes(q));
  const totalPages = Math.max(1, Math.ceil(filteredResults.length / PER_PAGE));
  const safePage = Math.min(page, totalPages);
  const visibleResults = filteredResults.slice((safePage - 1) * PER_PAGE, safePage * PER_PAGE);

  // Compute star performer + at-risk + distribution from results
  const { star, atRisk, dist, presentCount } = useMemo(() => {
    const results = detail?.results || [];
    const present = results.filter(r => r.marks_obtained != null);
    const sorted  = [...present].sort((a, b) => (b.marks_obtained ?? 0) - (a.marks_obtained ?? 0));
    const d = { "A+": 0, "A": 0, "B": 0, "C": 0, "D": 0 };
    present.forEach(r => {
      const g = getGrade(r.percentage);
      if (d[g] !== undefined) d[g]++;
    });
    return {
      star:   sorted[0] || null,
      atRisk: sorted[sorted.length - 1] || null,
      dist:   d,
      presentCount: present.length,
    };
  }, [detail]);

  const maxMarks = Number(detail?.max_marks ?? assessment.max_marks);

  function startEdit() {
    const seed = {};
    (detail?.results || []).forEach((r) => {
      seed[r.student_id] = {
        marks:  r.marks_obtained === null || r.marks_obtained === undefined ? "" : String(r.marks_obtained),
        absent: !!r.is_absent,
      };
    });
    setDrafts(seed);
    setSaveError(null);
    setEditing(true);
  }

  function cancelEdit() {
    setEditing(false);
    setDrafts({});
    setSaveError(null);
  }

  function setDraft(studentId, patch) {
    setDrafts((d) => ({ ...d, [studentId]: { ...d[studentId], ...patch } }));
  }

  // Only the rows the teacher actually touched are sent. The endpoint updates
  // exactly what it receives, so sending the whole class would rewrite rows
  // nobody edited and move their updated_at for no reason.
  const changed = useMemo(() => {
    if (!editing) return [];
    return (detail?.results || []).filter((r) => {
      const d = drafts[r.student_id];
      if (!d) return false;
      const was = r.marks_obtained === null || r.marks_obtained === undefined ? "" : String(r.marks_obtained);
      return d.absent !== !!r.is_absent || (d.marks ?? "") !== was;
    });
  }, [editing, drafts, detail]);

  // Mirrors the backend's own rule, so a teacher sees the problem before the
  // request rather than as a 400.
  const invalid = useMemo(() => {
    if (!editing) return [];
    return Object.entries(drafts).filter(([, d]) => {
      if (d.absent) return false;
      if (d.marks === "" || d.marks === undefined) return false;
      const v = parseFloat(d.marks);
      return Number.isNaN(v) || v < 0 || v > maxMarks;
    });
  }, [editing, drafts, maxMarks]);

  async function saveEdits() {
    if (!changed.length || invalid.length) return;
    setSaving(true);
    setSaveError(null);

    const token = localStorage.getItem("swais_faculty_token");
    const marks = changed.map((r) => {
      const d = drafts[r.student_id];
      return {
        student_id:     r.student_id,
        is_absent:      !!d.absent,
        marks_obtained: d.absent || d.marks === "" || d.marks === undefined ? null : parseFloat(d.marks),
      };
    });

    try {
      const res = await fetch(`${API}/api/v1/assessments/${assessment.assessment_id}/marks`, {
        method:  "PUT",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ marks }),
      });
      if (!res.ok) {
        const b = await res.json().catch(() => ({}));
        throw new Error(b.detail || `Could not save (HTTP ${res.status})`);
      }
      // The response is the whole assessment with recomputed average and
      // submitted count, so the drawer and the card behind it both refresh
      // from one source rather than guessing at the new totals.
      const updated = await res.json();
      setDetail(updated);
      setEditing(false);
      setDrafts({});
      onSaved?.(updated);
    } catch (err) {
      setSaveError(err?.message || "Could not save the corrections.");
    } finally {
      setSaving(false);
    }
  }

  return (
    // A side panel on phones and tablets, where it takes the whole height; a
    // large centred modal on a laptop, where a 576px strip left most of the
    // screen unused and squeezed the table.
    <div className="fixed inset-0 z-50 flex lg:items-center lg:justify-center lg:p-8"
      role="dialog" aria-modal="true" aria-label={assessment.title}>
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={onClose} />
      <div className="result-panel relative ml-auto lg:ml-0 w-full sm:max-w-xl lg:max-w-4xl bg-white h-full lg:h-auto lg:max-h-[90vh] lg:rounded-2xl overflow-hidden shadow-2xl flex flex-col">

        <div className="absolute top-0 left-0 right-0 h-1 ai-gradient" />

        {/* Header */}
        <div className="px-6 pt-6 pb-5" style={{ borderBottom: "1px solid rgba(99,102,241,0.1)" }}>
          <div className="flex items-start justify-between gap-3">
            <div className="flex-1 min-w-0">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold mb-2"
                style={{ background: cfg.bg, color: cfg.color }}>
                <span className="w-1.5 h-1.5 rounded-full" style={{ background: cfg.dot }} />
                {cfg.label}
              </span>
              <h2 className="text-base font-bold leading-snug" style={{ color: "#0F172A", fontFamily: "var(--font-space-grotesk)" }}>
                {assessment.title}
              </h2>
              {assessment.chapter && (
                <p className="text-xs mt-0.5" style={{ color: "#94A3B8" }}>{assessment.chapter}</p>
              )}
            </div>
            <button onClick={onClose}
              className="p-1.5 rounded-lg cursor-pointer transition-all"
              style={{ color: "#94A3B8" }}
              onMouseEnter={e => { e.currentTarget.style.background = "#FEF2F2"; e.currentTarget.style.color = "#EF4444"; }}
              onMouseLeave={e => { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = "#94A3B8"; }}>
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          {/* Meta pills — read from `detail` once it has loaded, so a
              correction updates the submitted count and average in place
              instead of showing the figures the list was opened with. */}
          <div className="flex flex-wrap gap-2 mt-3">
            {[
              { label: "Max Marks", value: maxMarks },
              { label: "Submitted", value: `${(detail ?? assessment).submitted}/${(detail ?? assessment).total_students}` },
              { label: "Avg Score", value: (detail ?? assessment).class_average ?? "—", highlight: true },
            ].map(m => (
              <div key={m.label} className="px-3 py-1.5 rounded-lg text-xs"
                style={{
                  background: m.highlight ? "#EEF2FF" : "#F8FAFC",
                  border: "1px solid",
                  borderColor: m.highlight ? "#C7D2FE" : "#E2E8F0",
                }}>
                <span style={{ color: "#94A3B8" }}>{m.label}: </span>
                <span className="font-bold" style={{ color: m.highlight ? "#6366F1" : "#0F172A" }}>{m.value}</span>
              </div>
            ))}
          </div>

          {/* Correct marks — only once there is something to correct. */}
          {!loading && (detail?.results?.length ?? 0) > 0 && (
            <div className="mt-3">
              {editing ? (
                <button onClick={cancelEdit} disabled={saving}
                  className="text-xs font-semibold px-3 py-1.5 rounded-lg cursor-pointer transition-all"
                  style={{ background: "#F8FAFC", color: "#64748B", border: "1px solid #E2E8F0", opacity: saving ? 0.6 : 1 }}>
                  Cancel
                </button>
              ) : (
                <button onClick={startEdit}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg cursor-pointer transition-all"
                  style={{ background: "#EEF2FF", color: "#6366F1", border: "1px solid #C7D2FE" }}>
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                      d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                  </svg>
                  Correct marks
                </button>
              )}
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto">
          {loading ? (
            <div className="p-12 text-center">
              <div className="w-8 h-8 rounded-full ai-gradient mx-auto mb-3 animate-pulse" />
              <p className="text-sm" style={{ color: "#94A3B8" }}>Loading results…</p>
            </div>
          ) : error ? (
            <div className="p-8 text-center text-sm" style={{ color: "#EF4444" }}>{error}</div>
          ) : (
            <>
              {/* Star + At-risk strip */}
              {presentCount > 0 && (
                <div className="px-5 pt-5 pb-3 grid grid-cols-2 gap-3">
                  {star && (
                    <div className="rounded-xl p-3"
                      style={{ background: "linear-gradient(135deg,#FFFBEB,#FEF3C7)", border: "1px solid #FCD34D" }}>
                      <p className="text-[10px] font-bold uppercase tracking-widest mb-1" style={{ color: "#D97706" }}>
                        ⭐ Star Performer
                      </p>
                      <p className="text-sm font-bold leading-tight" style={{ color: "#0F172A" }}>{star.student_name}</p>
                      <p className="text-xs mt-0.5" style={{ color: "#92400E" }}>
                        {star.marks_obtained}/{assessment.max_marks} · {star.percentage}%
                      </p>
                    </div>
                  )}
                  {atRisk && atRisk.result_id !== star?.result_id && (
                    <div className="rounded-xl p-3"
                      style={{ background: "linear-gradient(135deg,#FEF2F2,#FEE2E2)", border: "1px solid #FCA5A5" }}>
                      <p className="text-[10px] font-bold uppercase tracking-widest mb-1" style={{ color: "#DC2626" }}>
                        ⚠️ Needs Attention
                      </p>
                      <p className="text-sm font-bold leading-tight" style={{ color: "#0F172A" }}>{atRisk.student_name}</p>
                      <p className="text-xs mt-0.5" style={{ color: "#991B1B" }}>
                        {atRisk.marks_obtained}/{assessment.max_marks} · {atRisk.percentage}%
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Distribution */}
              {presentCount > 0 && (
                <div className="px-5 pb-3">
                  <p className="text-[10px] font-bold uppercase tracking-widest mb-2" style={{ color: "#94A3B8" }}>
                    Grade Distribution
                  </p>
                  <DistBar dist={dist} total={presentCount} />
                  <div className="flex flex-wrap gap-3 mt-2">
                    {["A+", "A", "B", "C", "D"].map(g => (
                      <div key={g} className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full" style={{ background: GRADE_STYLE[g].band }} />
                        <span className="text-[10px] font-semibold" style={{ color: "#475569" }}>
                          {g} <span style={{ color: "#94A3B8" }}>· {dist[g] || 0}</span>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Padded like the blocks above it; bare, the chips ran into
                  the drawer's left edge and "All" was cut off. */}
              <div className="px-5 pb-3 flex flex-col lg:flex-row lg:items-center gap-3">
                <div className="flex-1 min-w-0">
                  <SectionFilter
                    students={results}
                    value={section}
                    onChange={(next) => { setSection(next); setPage(1); }}
                  />
                </div>
                <input
                  value={search}
                  onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                  placeholder="Search student or roll no…"
                  aria-label="Search student"
                  className="w-full lg:w-64 px-3 py-2 text-sm rounded-xl focus:outline-none"
                  style={{ border: "1.5px solid #E2E8F0", background: "white", color: "#0F172A" }}
                />
              </div>

              {/* Results table */}
              <table className="w-full text-sm">
                <thead className="sticky top-0" style={{ background: "linear-gradient(135deg,#EEF2FF,#F5F3FF)", borderBottom: "1px solid rgba(99,102,241,0.1)" }}>
                  <tr>
                    {["Roll", "Name", ...(sections.length > 1 ? ["Sec"] : []), "Marks", "%", "Grade"].map((h) => (
                      <th key={h} className={`px-2 sm:px-3 py-3 text-[10px] font-bold uppercase tracking-wider whitespace-nowrap ${["Marks", "%"].includes(h) ? "text-right" : h === "Grade" ? "text-center" : "text-left"}`}
                        style={{ color: "#6366F1" }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visibleResults.map((r) => {
                    const d = editing ? drafts[r.student_id] : null;

                    // While editing, the percentage and grade follow what the
                    // teacher has typed, so they can see the effect of a
                    // correction before saving it.
                    const livePct = d
                      ? (d.absent || d.marks === "" || d.marks === undefined || Number.isNaN(parseFloat(d.marks))
                          ? null
                          : Math.round((parseFloat(d.marks) / maxMarks) * 10000) / 100)
                      : r.percentage;

                    const grade = getGrade(livePct);
                    const gs = GRADE_STYLE[grade];
                    const isStar    = !editing && star?.result_id   === r.result_id;
                    const isAtRisk  = !editing && atRisk?.result_id === r.result_id && !isStar;
                    const bad = d && !d.absent && d.marks !== "" && d.marks !== undefined &&
                                (Number.isNaN(parseFloat(d.marks)) || parseFloat(d.marks) < 0 || parseFloat(d.marks) > maxMarks);
                    return (
                      <tr key={r.student_id}
                        style={{
                          borderBottom: "1px solid #F1F5F9",
                          background: isStar ? "#FFFBEB30" : isAtRisk ? "#FEF2F230" : "transparent",
                        }}
                        onMouseEnter={e => { if (!isStar && !isAtRisk) e.currentTarget.style.background = "#EEF2FF40"; }}
                        onMouseLeave={e => { if (!isStar && !isAtRisk) e.currentTarget.style.background = "transparent"; }}>
                        <td className="px-2 sm:px-3 py-2.5 font-mono text-xs" style={{ color: "#94A3B8" }}>{r.roll_number}</td>
                        <td className="px-2 sm:px-3 py-2.5 font-medium" style={{ color: "#0F172A" }}>
                          <span className="inline-flex items-center gap-1">
                            {isStar   && <span title="Star performer">⭐</span>}
                            {isAtRisk && <span title="Needs attention">⚠️</span>}
                            {r.student_name}
                          </span>
                        </td>
                        {sections.length > 1 && (
                          <td className="px-2 sm:px-3 py-2.5 text-xs font-semibold" style={{ color: "#7C3AED" }}>
                            {r.section || "—"}
                          </td>
                        )}
                        <td className="px-2 sm:px-3 py-2.5 text-right whitespace-nowrap">
                          {editing ? (
                            <div className="flex items-center justify-end gap-1 sm:gap-1.5">
                              <input
                                type="number" min="0" max={maxMarks} step="0.01"
                                value={d?.marks ?? ""}
                                disabled={saving}
                                // A mark typed for a child ticked absent clears
                                // the tick, so the save sends is_absent false
                                // with the mark. Disabled, the box could not
                                // take the mark and the row stayed absent.
                                onChange={(ev) => setDraft(r.student_id,
                                  ev.target.value === ""
                                    ? { marks: "" }
                                    : { marks: ev.target.value, absent: false })}
                                aria-label={`Marks for ${r.student_name}`}
                                className="w-14 sm:w-16 px-1.5 sm:px-2 py-1 rounded-lg text-right text-sm font-semibold"
                                style={{
                                  background: d?.absent ? "#F8FAFC" : "#FFFFFF",
                                  color: "#0F172A",
                                  border: "1px solid",
                                  borderColor: bad ? "rgba(239,68,68,0.6)" : "#E2E8F0",
                                }} />
                              <label className="inline-flex items-center gap-1 text-[10px] font-semibold cursor-pointer"
                                style={{ color: d?.absent ? "#EF4444" : "#94A3B8" }}>
                                <input type="checkbox" checked={!!d?.absent} disabled={saving}
                                  onChange={(ev) => setDraft(r.student_id, ev.target.checked
                                    // Ticking absent empties the box, as on
                                    // Marks Entry: an old mark left beside the
                                    // tick reads as if it will still be saved.
                                    ? { absent: true, marks: "" }
                                    : { absent: false })} />
                                Abs
                              </label>
                            </div>
                          ) : r.is_absent ? (
                            <span className="text-xs px-2 py-0.5 rounded-full" style={{ background: "#FEF2F2", color: "#EF4444" }}>Absent</span>
                          ) : r.marks_obtained !== null && r.marks_obtained !== undefined ? (
                            <span className="font-semibold" style={{ color: "#0F172A" }}>{r.marks_obtained}</span>
                          ) : (
                            <span className="text-xs" style={{ color: "#94A3B8" }}>Not entered</span>
                          )}
                        </td>
                        <td className="px-2 sm:px-3 py-2.5 text-right text-xs whitespace-nowrap" style={{ color: "#64748B" }}>
                          {livePct !== null && livePct !== undefined ? `${livePct}%` : "—"}
                        </td>
                        <td className="px-2 sm:px-3 py-2.5 text-center">
                          <span className="px-2 py-0.5 rounded-full text-xs font-bold"
                            style={{ background: gs.bg, color: gs.color }}>{grade}</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {filteredResults.length === 0 && (
                <p className="text-sm text-center py-8" style={{ color: "#94A3B8" }}>
                  No student matches “{search}”.
                </p>
              )}
              <Pagination
                page={safePage}
                totalPages={totalPages}
                total={filteredResults.length}
                perPage={PER_PAGE}
                onChange={setPage}
                noun="students"
              />
            </>
          )}
        </div>

        {/* Save bar — only while correcting. Outside the scrolling body so it
            stays reachable with a long class list. */}
        {editing && (
          <div className="px-5 py-4" style={{ borderTop: "1px solid rgba(99,102,241,0.12)", background: "#FFFFFF" }}>
            {saveError && (
              <p className="text-xs mb-2" style={{ color: "#EF4444" }}>{saveError}</p>
            )}
            {invalid.length > 0 && (
              <p className="text-xs mb-2" style={{ color: "#EF4444" }}>
                {invalid.length} {invalid.length === 1 ? "mark is" : "marks are"} outside 0 to {maxMarks}.
              </p>
            )}
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs" style={{ color: "#94A3B8" }}>
                {changed.length === 0
                  ? "No changes yet"
                  : `${changed.length} ${changed.length === 1 ? "student" : "students"} changed`}
              </span>
              <button onClick={saveEdits}
                disabled={saving || !changed.length || invalid.length > 0}
                className="text-sm font-semibold px-4 py-2 rounded-xl cursor-pointer transition-all"
                style={{
                  background: (!changed.length || invalid.length) ? "#E2E8F0" : "#6366F1",
                  color:      (!changed.length || invalid.length) ? "#94A3B8" : "#FFFFFF",
                  cursor:     (saving || !changed.length || invalid.length) ? "not-allowed" : "pointer",
                }}>
                {saving ? "Saving…" : "Save corrections"}
              </button>
            </div>
          </div>
        )}
      </div>

      <style>{`
        @keyframes slideInRight {
          from { transform: translateX(100%); opacity: 0; }
          to   { transform: translateX(0);    opacity: 1; }
        }
      `}</style>
    </div>
  );
}

/* ── Main Page ────────────────────────────────────────────────── */
export default function AssessmentsPage() {
  const [assessments,    setAssessments]    = useState([]);
  const [isLoading,      setIsLoading]      = useState(true);
  const [error,          setError]          = useState(null);
  const [selected,       setSelected]       = useState(null);
  const [typeFilter,     setTypeFilter]     = useState("all");
  const [subjectFilter,  setSubjectFilter]  = useState("all");
  const [listSection,    setListSection]    = useState("");
  const [assessmentPage, setAssessmentPage] = useState(1);
  const [monthlySection, setMonthlySection] = useState("");
  const [monthlyPage,    setMonthlyPage]    = useState(1);

  /* Two ways to read the same marks. "By test" is the existing list — how the
     class did on one paper. "By student" answers the question a parent meeting
     starts from: how is this child doing in this subject this month, across
     every test. Editing stays in the per-test drawer, which both views open. */
  const [view,     setView]     = useState("test");   // "test" | "student"
  const [month,    setMonth]    = useState(() => new Date().toISOString().slice(0, 7));
  const [monthly,  setMonthly]  = useState(null);     // { forKey, data } | { forKey, error }
  const [monthlySearch, setMonthlySearch] = useState("");
  // "studentId:assessmentId" of the mark being edited in place, or null.
  const [editingCell, setEditingCell] = useState(null);
  // Bumped after any save, so the student-wise table re-reads the month.
  const [monthlyReload, setMonthlyReload] = useState(0);

  const monthKey = `${month}|${subjectFilter}`;

  useEffect(() => {
    if (view !== "student") return;
    let cancelled = false;
    fetchMonthlyMarks(month, subjectFilter)
      .then((d) => { if (!cancelled) setMonthly({ forKey: monthKey, data: d }); })
      .catch((e) => {
        if (!cancelled) {
          setMonthly({ forKey: monthKey, error: e?.message || "Could not load the month's marks." });
        }
      });
    return () => { cancelled = true; };
  }, [view, month, subjectFilter, monthKey, monthlyReload]);

  const monthReady   = monthly && monthly.forKey === monthKey;
  const monthlyData  = monthReady ? monthly.data : null;
  const monthlyError = monthReady ? monthly.error : null;
  const monthlyStudents = monthlyData?.students || [];
  const monthlySections = [...new Set(
    monthlyStudents.map((student) => (student.section || "").trim()).filter(Boolean)
  )].sort();
  const mq = monthlySearch.trim().toLowerCase();
  const filteredMonthlyStudents = monthlyStudents
    .filter((student) => !monthlySection || (student.section || "").trim() === monthlySection)
    .filter((student) => !mq ||
      (student.name || "").toLowerCase().includes(mq) ||
      String(student.roll_number || "").toLowerCase().includes(mq));
  const monthlyTotalPages = Math.max(1, Math.ceil(filteredMonthlyStudents.length / PER_PAGE));
  const safeMonthlyPage = Math.min(monthlyPage, monthlyTotalPages);
  const visibleMonthlyStudents = filteredMonthlyStudents.slice(
    (safeMonthlyPage - 1) * PER_PAGE,
    safeMonthlyPage * PER_PAGE
  );

  useEffect(() => {
    const token = localStorage.getItem("swais_faculty_token");
    if (!token) {
      setAssessments([]);
      setIsLoading(false);
      return;
    }
    // The list is class-scoped too. Sending no class_id is what made the same
    // assessments — and the same selected one — appear under every class.
    fetch(`${API}${withClass("/api/v1/assessments")}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async (r) => {
        if (!r.ok) {
          const body = await r.json().catch(() => ({}));
          throw new Error(body.detail || `Error ${r.status}`);
        }
        return r.json();
      })
      .then(d => setAssessments(d.assessments || []))
      .catch((err) => {
        // API unavailable — show empty state, no mock data
        setAssessments([]);
        setError(err?.message || "Unable to load assessments.");
      })
      .finally(() => setIsLoading(false));
  }, []);

  const formatDate = (d) =>
    d ? new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—";

  // Type counts for summary strip + filter chips
  const typeCounts = useMemo(() => {
    const c = { all: assessments.length, quiz: 0, test: 0, exam: 0, assignment: 0 };
    assessments.forEach(a => { c[a.assessment_type] = (c[a.assessment_type] || 0) + 1; });
    return c;
  }, [assessments]);

  const subjects = useMemo(() => {
    const s = [...new Set(assessments.map(a => a.subject).filter(Boolean))].sort();
    return s;
  }, [assessments]);

  const filtered = useMemo(() => {
    return assessments.filter(a => {
      const typeMatch    = typeFilter    === "all" || a.assessment_type === typeFilter;
      const subjectMatch = subjectFilter === "all" || a.subject === subjectFilter;
      return typeMatch && subjectMatch && inSection(a, listSection);
    });
  }, [assessments, typeFilter, subjectFilter, listSection]);
  const assessmentTotalPages = Math.max(1, Math.ceil(filtered.length / PER_PAGE));
  const safeAssessmentPage = Math.min(assessmentPage, assessmentTotalPages);
  const visibleAssessments = filtered.slice(
    (safeAssessmentPage - 1) * PER_PAGE,
    safeAssessmentPage * PER_PAGE
  );

  return (
    <>
      <div className="max-w-7xl mx-auto space-y-6 animate-fade-in">

        {/* Header */}
        <div className="flex items-end justify-between">
          <div>
            <div className="flex items-center gap-2 mb-0.5">
              <div className="w-8 h-8 rounded-lg ai-gradient flex items-center justify-center">
                <svg className="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
                </svg>
              </div>
              <h1 className="text-2xl font-bold" style={{ color: "#F1F5F9", fontFamily: "var(--font-space-grotesk)" }}>
                Assessments
              </h1>
            </div>
            <p className="text-sm pl-10" style={{ color: "#94A3B8" }}>
              <span className="font-semibold" style={{ color: "#6366F1" }}>{assessments.length}</span> assessments · Click any card to view results
            </p>
          </div>
        </div>

        {/* ── Summary Stat Strip ────────────────────────────── */}
        {/* Assignments have their own page; they are a different table, so a
            tile here could only ever read 0. */}
        {!isLoading && !error && assessments.length > 0 && (
          <div className="grid grid-cols-3 gap-3">
            {[
              { type: "quiz",       icon: "📝", label: "Quizzes" },
              { type: "test",       icon: "📋", label: "Tests" },
              { type: "exam",       icon: "🎯", label: "Exams" },
            ].map(s => {
              const cfg = TYPE_CONFIG[s.type];
              const count = typeCounts[s.type] || 0;
              return (
                <div key={s.type} className="bg-white rounded-2xl p-4"
                  style={{ border: "1px solid rgba(99,102,241,0.08)", boxShadow: "0 1px 3px rgba(99,102,241,0.04)" }}>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xl">{s.icon}</span>
                    <span className="w-2 h-2 rounded-full" style={{ background: cfg.dot }} />
                  </div>
                  <p className="text-2xl font-bold leading-none" style={{ color: "#0F172A" }}>{count}</p>
                  <p className="text-xs mt-1" style={{ color: "#94A3B8" }}>{s.label}</p>
                </div>
              );
            })}
          </div>
        )}

        {/* ── View switch ───────────────────────────────────── */}
        {!isLoading && !error && assessments.length > 0 && (
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex gap-2">
              {[{ v: "test", l: "By test" }, { v: "student", l: "By student" }].map((o) => {
                const on = view === o.v;
                return (
                  <button key={o.v} onClick={() => setView(o.v)}
                    className="text-xs font-semibold px-3 py-1.5 rounded-lg cursor-pointer transition-all"
                    style={{
                      background: on ? "#EEF2FF" : "#FFFFFF",
                      color:      on ? "#6366F1" : "#64748B",
                      border:     `1px solid ${on ? "#C7D2FE" : "#E2E8F0"}`,
                    }}>
                    {o.l}
                  </button>
                );
              })}
            </div>

            {/* The month only narrows the student-wise view; the test list is
                already date-ordered and short enough to scan. */}
            {view === "student" && (
              <label className="flex items-center gap-2 text-xs" style={{ color: "#94A3B8" }}>
                Month
                <Select
                  value={month}
                  onChange={(value) => {
                    setMonth(value);
                    setMonthlySection("");
                    setMonthlyPage(1);
                  }}
                  options={recentMonths().map((m) => ({ value: m, label: monthLabel(m) }))}
                  size="sm"
                  aria-label="Month"
                />
              </label>
            )}
          </div>
        )}

        {/* ── Filters Row ───────────────────────────────────── */}
        {!isLoading && !error && assessments.length > 0 && (
          <div className="flex flex-col gap-3">
            {/* Type filter chips */}
            <div className="flex flex-wrap gap-2" style={{ display: view === "student" ? "none" : undefined }}>
              {[
                { value: "all",        label: "All Types",   color: "#64748B", bg: "#F1F5F9" },
                { value: "quiz",       label: "Quiz",        color: TYPE_CONFIG.quiz.color,       bg: TYPE_CONFIG.quiz.bg },
                { value: "test",       label: "Test",        color: TYPE_CONFIG.test.color,       bg: TYPE_CONFIG.test.bg },
                { value: "exam",       label: "Exam",        color: TYPE_CONFIG.exam.color,       bg: TYPE_CONFIG.exam.bg },
              ].map(c => {
                const isActive = typeFilter === c.value;
                const count = typeCounts[c.value] || 0;
                return (
                  <button key={c.value}
                    onClick={() => { setTypeFilter(c.value); setAssessmentPage(1); }}
                    className="px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer transition-all"
                    style={{
                      background: isActive ? c.color : c.bg,
                      color:      isActive ? "white" : c.color,
                      border:     "1px solid",
                      borderColor: isActive ? c.color : "transparent",
                    }}>
                    {c.label} <span style={{ opacity: 0.7 }}>· {count}</span>
                  </button>
                );
              })}
            </div>

            {/* Subject filter — shown only when multiple subjects exist */}
            {subjects.length > 1 && (
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-semibold" style={{ color: "#64748B" }}>Subject:</span>
                {["all", ...subjects].map(s => {
                  const isActive = subjectFilter === s;
                  return (
                    <button key={s}
                      onClick={() => {
                        setSubjectFilter(s);
                        setMonthlySection("");
                        setMonthlyPage(1);
                        setAssessmentPage(1);
                      }}
                      className="px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer transition-all"
                      style={{
                        background: isActive ? "#6366F1" : "#EEF2FF",
                        color:      isActive ? "white"   : "#6366F1",
                        border:     "1px solid",
                        borderColor: isActive ? "#6366F1" : "transparent",
                      }}>
                      {s === "all" ? "All Subjects" : s}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Section filter for the test cards — By student has its own. */}
            {view === "test" && (
              <ListSectionChips
                items={assessments}
                value={listSection}
                onChange={(next) => { setListSection(next); setAssessmentPage(1); }}
              />
            )}
          </div>
        )}

        {/* ── Student-wise view ─────────────────────────────── */}
        {view === "student" && (
          !monthReady ? (
            <div className="bg-white rounded-2xl p-12 text-center" style={{ border: "1px solid rgba(99,102,241,0.08)" }}>
              <div className="w-8 h-8 rounded-full ai-gradient mx-auto mb-3 animate-pulse" />
              <p className="text-sm" style={{ color: "#94A3B8" }}>Loading {monthLabel(month)}…</p>
            </div>
          ) : monthlyError ? (
            <div className="bg-white rounded-2xl p-8 text-center" style={{ border: "1px solid #FCA5A5" }}>
              <p className="text-sm" style={{ color: "#EF4444" }}>{monthlyError}</p>
            </div>
          ) : (monthlyData?.assessments?.length ?? 0) === 0 ? (
            <div className="bg-white rounded-2xl p-12 text-center" style={{ border: "1px solid rgba(99,102,241,0.1)" }}>
              <p className="text-base font-semibold mb-1" style={{ color: "#0F172A" }}>
                No tests in {monthLabel(month)}
              </p>
              <p className="text-sm" style={{ color: "#94A3B8" }}>
                {subjectFilter === "all" ? "Try another month." : `No ${subjectFilter} tests this month. Try another month or subject.`}
              </p>
            </div>
          ) : (
            <div className="bg-white rounded-2xl overflow-hidden" style={{ border: "1px solid rgba(99,102,241,0.08)" }}>
              <div className="px-5 py-3 flex flex-wrap items-baseline gap-2" style={{ borderBottom: "1px solid rgba(99,102,241,0.1)" }}>
                <span className="text-sm font-bold" style={{ color: "#0F172A" }}>
                  {subjectFilter === "all" ? "All subjects" : subjectFilter} · {monthLabel(month)}
                </span>
                <span className="text-xs" style={{ color: "#94A3B8" }}>
                  {monthlyData.assessments.length} {monthlyData.assessments.length === 1 ? "test" : "tests"} ·
                  {" "}{monthlyData.students.length} students · click a mark to change it, or a test name to edit the whole test
                </span>
              </div>

              <div className="px-5 py-3 flex flex-col lg:flex-row lg:items-center gap-3">
                <div className="flex-1 min-w-0">
                  <SectionFilter
                    students={monthlyStudents}
                    value={monthlySection}
                    onChange={(next) => { setMonthlySection(next); setMonthlyPage(1); }}
                  />
                </div>
                <input
                  value={monthlySearch}
                  onChange={(e) => { setMonthlySearch(e.target.value); setMonthlyPage(1); }}
                  placeholder="Search student or roll no…"
                  aria-label="Search student"
                  className="w-full lg:w-64 px-3 py-2 text-sm rounded-xl focus:outline-none"
                  style={{ border: "1.5px solid #E2E8F0", background: "white", color: "#0F172A" }}
                />
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-sm" style={{ minWidth: 640 }}>
                  <thead style={{ background: "linear-gradient(135deg,#EEF2FF,#F5F3FF)", borderBottom: "1px solid rgba(99,102,241,0.1)" }}>
                    <tr>
                      <th className="px-4 py-3 text-left text-[10px] font-bold uppercase tracking-widest" style={{ color: "#6366F1" }}>Roll</th>
                      <th className="px-4 py-3 text-left text-[10px] font-bold uppercase tracking-widest" style={{ color: "#6366F1" }}>Student</th>
                      {monthlySections.length > 1 && (
                        <th className="px-4 py-3 text-left text-[10px] font-bold uppercase tracking-widest" style={{ color: "#6366F1" }}>Section</th>
                      )}
                      {monthlyData.assessments.map((a) => (
                        <th key={a.assessment_id}
                          onClick={() => setSelected(a)}
                          title={`${a.title} — click to view and edit marks`}
                          className="px-3 py-3 text-center text-[10px] font-bold uppercase tracking-widest cursor-pointer"
                          style={{ color: "#6366F1" }}>
                          <div className="truncate" style={{ maxWidth: 110 }}>{a.title}</div>
                          <div className="font-medium normal-case" style={{ color: "#94A3B8" }}>
                            {formatDate(a.assessment_date)} · /{a.max_marks}
                          </div>
                        </th>
                      ))}
                      <th className="px-4 py-3 text-right text-[10px] font-bold uppercase tracking-widest" style={{ color: "#6366F1" }}>Total</th>
                      <th className="px-4 py-3 text-right text-[10px] font-bold uppercase tracking-widest" style={{ color: "#6366F1" }}>%</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleMonthlyStudents.map((s) => {
                      const cellFor = (id) => s.marks.find((m) => m.assessment_id === id);
                      const grade = getGrade(s.percentage);
                      const gs = GRADE_STYLE[grade];
                      return (
                        <tr key={s.student_id} style={{ borderBottom: "1px solid #F1F5F9" }}>
                          <td className="px-4 py-2.5 font-mono text-xs" style={{ color: "#94A3B8" }}>{s.roll_number}</td>
                          <td className="px-4 py-2.5 font-medium" style={{ color: "#0F172A" }}>{s.name}</td>
                          {monthlySections.length > 1 && (
                            <td className="px-4 py-2.5 text-xs font-semibold" style={{ color: "#7C3AED" }}>{s.section || "—"}</td>
                          )}
                          {monthlyData.assessments.map((a) => {
                            const c = cellFor(a.assessment_id);
                            const key = `${s.student_id}:${a.assessment_id}`;
                            return (
                              <td key={a.assessment_id} className="px-2 py-2 text-center"
                                style={{ fontVariantNumeric: "tabular-nums" }}>
                                {editingCell === key ? (
                                  <MarkEditor
                                    assessment={a}
                                    studentId={s.student_id}
                                    cell={c}
                                    onDone={() => setEditingCell(null)}
                                    onSaved={() => setMonthlyReload((n) => n + 1)}
                                  />
                                ) : (
                                  <button type="button"
                                    onClick={() => setEditingCell(key)}
                                    title={`Change ${s.name}'s mark on ${a.title}`}
                                    className="min-w-[3rem] px-2 py-1 rounded-lg cursor-pointer transition-colors hover:bg-indigo-50">
                                    {!c ? (
                                      <span style={{ color: "#CBD5E1" }}>—</span>
                                    ) : c.is_absent ? (
                                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full"
                                        style={{ background: "#FEF2F2", color: "#EF4444" }}>Abs</span>
                                    ) : c.marks_obtained === null || c.marks_obtained === undefined ? (
                                      <span className="text-xs" style={{ color: "#CBD5E1" }}>not entered</span>
                                    ) : (
                                      <span className="font-semibold" style={{ color: "#0F172A" }}>{round2(c.marks_obtained)}</span>
                                    )}
                                  </button>
                                )}
                              </td>
                            );
                          })}
                          <td className="px-4 py-2.5 text-right font-semibold" style={{ color: "#0F172A", fontVariantNumeric: "tabular-nums" }}>
                            {s.total === null || s.total === undefined ? "—" : `${round2(s.total)} / ${round2(s.max_total)}`}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            {s.percentage === null || s.percentage === undefined ? (
                              <span style={{ color: "#CBD5E1" }}>—</span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full text-xs font-bold"
                                style={{ background: gs.bg, color: gs.color }}>{s.percentage}%</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {filteredMonthlyStudents.length === 0 && (
                <p className="text-sm text-center py-8" style={{ color: "#94A3B8" }}>
                  No student matches “{monthlySearch}”.
                </p>
              )}

              <Pagination
                page={safeMonthlyPage}
                totalPages={monthlyTotalPages}
                total={filteredMonthlyStudents.length}
                perPage={PER_PAGE}
                onChange={setMonthlyPage}
                noun="students"
              />

              <Pagination
                page={safeMonthlyPage}
                totalPages={monthlyTotalPages}
                total={filteredMonthlyStudents.length}
                perPage={PER_PAGE}
                onChange={setMonthlyPage}
                noun="students"
              />

              {/* A student absent for one of four tests is scored out of the
                  three they sat, not all four — otherwise a day off reads as a
                  collapse in performance. */}
              <p className="px-5 py-3 text-xs" style={{ color: "#94A3B8", borderTop: "1px solid #F1F5F9" }}>
                Totals count only the tests a student sat. Absences and marks not yet entered are excluded.
              </p>
            </div>
          )
        )}

        {/* ── Cards ─────────────────────────────────────────── */}
        {view === "test" && (isLoading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[1,2,3].map(i => (
              <div key={i} className="bg-white rounded-2xl p-5" style={{ border: "1px solid #E2E8F0" }}>
                <div className="skeleton h-5 w-16 mb-3 rounded-full" />
                <div className="skeleton h-4 w-3/4 mb-2" />
                <div className="skeleton h-3 w-1/2 mb-4" />
                <div className="skeleton h-2 w-full rounded-full" />
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="bg-white rounded-2xl p-8 text-center text-sm"
            style={{ border: "1px solid #FCA5A5", color: "#EF4444" }}>{error}</div>
        ) : filtered.length === 0 ? (
          <div className="bg-white rounded-2xl p-12 text-center"
            style={{ border: "1px solid rgba(99,102,241,0.1)" }}>
            <p className="text-sm" style={{ color: "#94A3B8" }}>No assessments found for this filter.</p>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {visibleAssessments.map((a) => {
              const cfg = TYPE_CONFIG[a.assessment_type] || TYPE_CONFIG.test;
              const submittedPct = a.total_students
                ? Math.round((a.submitted / a.total_students) * 100)
                : 0;
              const avgPct = (a.class_average != null && a.max_marks)
                ? Math.round((a.class_average / a.max_marks) * 100)
                : null;
              const grade = getGrade(avgPct);
              const gs = GRADE_STYLE[grade];

              return (
                <button
                  key={a.assessment_id}
                  onClick={() => setSelected(a)}
                  className="bg-white rounded-2xl p-5 text-left group transition-all duration-200 cursor-pointer"
                  style={{ border: "1px solid rgba(99,102,241,0.1)" }}
                  onMouseEnter={e => { e.currentTarget.style.border = "1px solid #A5B4FC"; e.currentTarget.style.boxShadow = "0 8px 24px rgba(99,102,241,0.12)"; e.currentTarget.style.transform = "translateY(-2px)"; }}
                  onMouseLeave={e => { e.currentTarget.style.border = "1px solid rgba(99,102,241,0.1)"; e.currentTarget.style.boxShadow = "none"; e.currentTarget.style.transform = "translateY(0)"; }}
                >
                  <div className="flex items-start justify-between mb-3">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold"
                      style={{ background: cfg.bg, color: cfg.color }}>
                      <span className="w-1.5 h-1.5 rounded-full" style={{ background: cfg.dot }} />
                      {cfg.label}
                    </span>
                    <span className="text-xs" style={{ color: "#94A3B8" }}>{formatDate(a.assessment_date)}</span>
                  </div>

                  <h3 className="text-sm font-bold leading-snug mb-1" style={{ color: "#0F172A", fontFamily: "var(--font-space-grotesk)" }}>
                    {a.title}
                  </h3>
                  <div className="flex items-center gap-2 mb-2 flex-wrap">
                    {a.subject && (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full"
                        style={{ background: "#EEF2FF", color: "#6366F1" }}>
                        {a.subject}
                      </span>
                    )}
                    {a.chapter && (
                      <p className="text-xs truncate" style={{ color: "#94A3B8" }}>{a.chapter}</p>
                    )}
                  </div>

                  {/* Submission progress */}
                  <div className="mb-3">
                    <div className="flex justify-between text-[10px] mb-1" style={{ color: "#94A3B8" }}>
                      <span>Submitted</span>
                      <span>{a.submitted}/{a.total_students} · {submittedPct}%</span>
                    </div>
                    <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "#EEF2FF" }}>
                      <div className="h-full rounded-full ai-gradient transition-all"
                        style={{ width: `${submittedPct}%` }} />
                    </div>
                  </div>

                  {/* Performance band — synthetic distribution from avg */}
                  {avgPct != null && (
                    <div className="mb-3">
                      <div className="flex justify-between text-[10px] mb-1" style={{ color: "#94A3B8" }}>
                        <span>Class Performance</span>
                        <span style={{ color: gs.color, fontWeight: 700 }}>Grade {grade}</span>
                      </div>
                      <div className="h-2 rounded-full overflow-hidden" style={{ background: "#F1F5F9" }}>
                        <div className="h-full rounded-full transition-all"
                          style={{
                            width: `${avgPct}%`,
                            background: `linear-gradient(90deg, ${gs.band}, ${gs.color})`,
                          }} />
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-2"
                    style={{ borderTop: "1px solid #F1F5F9" }}>
                    <span className="text-xs" style={{ color: "#94A3B8" }}>
                      Max: <strong style={{ color: "#0F172A" }}>{a.max_marks}</strong>
                    </span>
                    <AvgPill avg={a.class_average} max={a.max_marks} />
                  </div>
                </button>
              );
            })}
          </div>
        ))}
        {view === "test" && !isLoading && !error && filtered.length > 0 && (
          <div className="bg-white rounded-2xl" style={{ border: "1px solid rgba(99,102,241,0.1)" }}>
            <Pagination
              page={safeAssessmentPage}
              totalPages={assessmentTotalPages}
              total={filtered.length}
              perPage={PER_PAGE}
              onChange={setAssessmentPage}
              noun="assessments"
            />
          </div>
        )}
      </div>

      {selected && (
        <ResultDrawer
          assessment={selected}
          onClose={() => setSelected(null)}
          // A correction changes the submitted count and the class average, so
          // the card behind the drawer is patched from the same response
          // rather than left showing the pre-correction figures until reload.
          onSaved={(updated) => {
            setAssessments((list) =>
              list.map((a) =>
                a.assessment_id === updated.assessment_id ? { ...a, ...updated } : a
              )
            );
            setSelected((s) => (s ? { ...s, ...updated } : s));
            setMonthlyReload((n) => n + 1);
          }}
        />
      )}
    </>
  );
}
