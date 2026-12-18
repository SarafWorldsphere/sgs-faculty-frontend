"use client";

import { useState, useEffect } from "react";
import Pagination from "@/components/ui/Pagination";
import SectionFilter from "@/components/ui/SectionFilter";
import Select from "@/components/ui/Select";
import { withClass } from "@/lib/activeClass";
import {
  VIEWS, monthKey, monthLabel, scoreColor, fmtMarks, summarise, rank,
  testAverage, averageOf, testLabel, shortDate,
} from "@/lib/reportGrid";

const API = process.env.NEXT_PUBLIC_API_BASE_URL;

// Rows per page in the rankings table.
const PER_PAGE = 12;

/* ── helpers ─────────────────────────────────────── */
function getGrade(pct) {
  if (pct == null) return "—";
  if (pct >= 90) return "A+";
  if (pct >= 75) return "A";
  if (pct >= 60) return "B";
  if (pct >= 45) return "C";
  return "D";
}

const GRADE_COLOR = {
  "A+": { color: "#10B981", bg: "#ECFDF5" },
  "A":  { color: "#10B981", bg: "#ECFDF5" },
  "B":  { color: "#6366F1", bg: "#EEF2FF" },
  "C":  { color: "#F59E0B", bg: "#FFFBEB" },
  "D":  { color: "#EF4444", bg: "#FEF2F2" },
  "—":  { color: "#94A3B8", bg: "#F8FAFC" },
};

function gradeColor(pct) {
  if (pct == null) return "#94A3B8";
  if (pct >= 90) return "#10B981";
  if (pct >= 75) return "#06B6D4";
  if (pct >= 60) return "#6366F1";
  if (pct >= 45) return "#F59E0B";
  return "#EF4444";
}

/* ── PercentBar ──────────────────────────────────── */
function PercentBar({ value }) {
  const pct = value ?? 0;
  const gradient =
    pct >= 80 ? "linear-gradient(90deg,#10B981,#06B6D4)" :
    pct >= 50 ? "linear-gradient(90deg,#F59E0B,#FBBF24)" :
               "linear-gradient(90deg,#EF4444,#F87171)";
  return (
    <div className="flex items-center gap-2">
      <div className="flex-1 h-1.5 rounded-full overflow-hidden" style={{ background: "#EEF2FF" }}>
        <div className="h-full rounded-full transition-all duration-700" style={{ width: `${pct}%`, background: gradient }} />
      </div>
      <span className="text-xs font-semibold w-10 text-right" style={{ color: "#475569" }}>
        {value != null ? `${value}%` : "—"}
      </span>
    </div>
  );
}

/* ── Donut chart (pure CSS/SVG) ──────────────────── */
// `empty` is "no assessments recorded", which is not the same as scoring zero.
// Showing a bold 0% for it is what made an absent-data screen look like a
// calculation that had run and returned nothing.
function DonutChart({ pct, color, size = 120, empty = false }) {
  const r   = 46;
  const circ = 2 * Math.PI * r;
  const fill = empty ? 0 : ((pct ?? 0) / 100) * circ;
  return (
    <svg width={size} height={size} viewBox="0 0 100 100">
      <circle cx="50" cy="50" r={r} fill="none" stroke="#EEF2FF" strokeWidth="10" />
      <circle cx="50" cy="50" r={r} fill="none"
        stroke={color} strokeWidth="10"
        strokeDasharray={`${fill} ${circ - fill}`}
        strokeLinecap="round"
        strokeDashoffset={circ / 4}
        style={{ transition: "stroke-dasharray 0.8s ease" }} />
      <text x="50" y="46" textAnchor="middle" fontSize="16" fontWeight="700"
        fill={empty ? "#94A3B8" : "#0F172A"}>{empty ? "—" : `${pct ?? 0}%`}</text>
      <text x="50" y="60" textAnchor="middle" fontSize="8" fill="#94A3B8">
        {empty ? "no data" : "avg score"}
      </text>
    </svg>
  );
}

/* ── AI Insights panel ───────────────────────────── */
function AIInsightsPanel({ text, onClose }) {
  return (
    <div className="rounded-2xl p-5 space-y-3 mt-4"
      style={{ background: "linear-gradient(135deg,#EEF2FF,#F5F3FF)", border: "1px solid rgba(99,102,241,0.2)" }}>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded-lg ai-gradient flex items-center justify-center">
            <svg className="w-3.5 h-3.5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
            </svg>
          </div>
          <span className="text-sm font-bold" style={{ color: "#4338CA" }}>AI Insights</span>
        </div>
        <button onClick={onClose} className="text-xs px-2.5 py-1 rounded-lg cursor-pointer"
          style={{ color: "#6366F1", background: "white" }}>Close</button>
      </div>
      <p className="text-sm leading-relaxed whitespace-pre-wrap" style={{ color: "#1E293B" }}>{text}</p>
    </div>
  );
}

/* ── StudentSpotlight ────────────────────────────── */
function StudentSpotlight({ student, tests, viewLabel, subject, onBack }) {
  const [aiText,      setAiText]      = useState(null);
  const [aiLoading,   setAiLoading]   = useState(false);

  const handleStudentAnalytics = async () => {
    const token = localStorage.getItem("swais_faculty_token");
    setAiLoading(true);
    setAiText(null);
    try {
      const res = await fetch(`${API}/api/v1/analytics/student`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ studentName: student.name, subject }),
      });
      const data = await res.json();
      setAiText(data?.analysis || data?.message || JSON.stringify(data));
    } catch {
      setAiText("Failed to get AI analysis. Please try again.");
    } finally {
      setAiLoading(false);
    }
  };

  // With no assessments there is nothing to rank or average. Showing "0%" and
  // "Rank #1" here reads as a measured result rather than missing data, which
  // is what made this look like a broken calculation.
  const scored = student.avg != null;

  const pct   = student.avg ?? 0;
  const grade = getGrade(pct);
  const gc    = GRADE_COLOR[grade] || GRADE_COLOR["—"];
  const color = gradeColor(pct);
  const initials = student.name.split(" ").map(w => w[0]).slice(0, 2).join("");

  const stats = [
    { label: "Class Rank",  value: scored ? `#${student.rank}` : "—", sub: viewLabel },
    { label: "Average",     value: scored ? `${pct}%` : "—",          sub: viewLabel },
    { label: "Best",        value: student.best ? `${student.best.mark.percent}%` : "—",
      sub: student.best ? (student.best.test.exam_name || student.best.test.title) : "—" },
    { label: "Tests taken", value: `${student.taken}/${tests.length}`, sub: student.absent ? `${student.absent} absent` : "attempted" },
  ];
  // Every mark in this view, newest first: the detail behind the averages,
  // and where the weekly summary column leads.
  const allMarks = (student.marks || [])
    .map((m) => ({ m, t: tests.find((t) => t.assessment_id === m.assessment_id) }))
    .filter((x) => x.t)
    .sort((a, b) => String(b.t.date || "").localeCompare(String(a.t.date || "")));

  return (
    <div className="bg-white rounded-2xl p-6 space-y-5"
      style={{ border: "1px solid rgba(99,102,241,0.12)", boxShadow: "0 4px 20px rgba(99,102,241,0.08)" }}>

      {/* Back + title */}
      <div className="flex items-center justify-between">
        <button onClick={onBack}
          className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg cursor-pointer transition-all"
          style={{ color: "#6366F1", background: "#EEF2FF" }}
          onMouseEnter={e => e.currentTarget.style.background = "#C7D2FE"}
          onMouseLeave={e => e.currentTarget.style.background = "#EEF2FF"}>
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
          </svg>
          Class Overview
        </button>
        <div className="flex items-center gap-2">
          <button onClick={handleStudentAnalytics} disabled={aiLoading}
            className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg cursor-pointer transition-all"
            style={{ color: "white", background: aiLoading ? "#A5B4FC" : "linear-gradient(135deg,#6366F1,#8B5CF6)" }}>
            {aiLoading ? "Analysing…" : "AI Analysis"}
          </button>
          <span className="text-xs font-semibold px-2.5 py-1 rounded-lg"
            style={{ background: "#F8FAFC", color: "#94A3B8" }}>Student Spotlight</span>
        </div>
      </div>
      {aiText && <AIInsightsPanel text={aiText} onClose={() => setAiText(null)} />}

      {/* Profile + donut */}
      <div className="flex items-center gap-5">
        <DonutChart pct={pct} color={color} size={110} empty={!scored} />
        <div className="flex-1">
          <div className="flex items-center gap-2 mb-1">
            <div className="w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold text-white shrink-0"
              style={{ background: "linear-gradient(135deg,#6366F1,#8B5CF6)" }}>{initials}</div>
            <div>
              <p className="font-bold text-sm leading-tight" style={{ color: "#0F172A" }}>{student.name}</p>
              <p className="font-mono text-xs" style={{ color: "#94A3B8" }}>{student.roll_number}</p>
            </div>
          </div>
          <div className="flex gap-2 mt-2">
            {scored ? (
              <>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold"
                  style={{ background: gc.bg, color: gc.color }}>Grade {grade}</span>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold"
                  style={{ background: "#EEF2FF", color: "#6366F1" }}>Rank #{student.rank}</span>
              </>
            ) : (
              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold"
                style={{ background: "#F1F5F9", color: "#94A3B8" }}>Not assessed yet</span>
            )}
          </div>
          {scored && (
            <div className="mt-3">
              <PercentBar value={pct} />
            </div>
          )}
        </div>
      </div>

      {/* Stat cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {stats.map(s => (
          <div key={s.label} className="rounded-xl p-3 text-center"
            style={{ background: "#F8FAFC", border: "1px solid #E2E8F0" }}>
            <p className="text-[10px] font-semibold uppercase tracking-wide mb-1" style={{ color: "#94A3B8" }}>{s.label}</p>
            <p className="text-lg font-bold" style={{ color: "#0F172A" }}>{s.value}</p>
            <p className="text-[10px]" style={{ color: "#CBD5E1" }}>{s.sub}</p>
          </div>
        ))}
      </div>

      {/* Every mark */}
      {allMarks.length > 0 && (
        <div>
          <p className="text-[10px] font-bold uppercase tracking-widest mb-2" style={{ color: "#94A3B8" }}>
            Marks · {allMarks.length} tests
          </p>
          <div className="max-h-64 overflow-y-auto rounded-xl" style={{ border: "1px solid #E2E8F0" }}>
            {allMarks.map(({ m, t }) => {
              const c = scoreColor(m.percent);
              return (
                <div key={t.assessment_id} className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                  style={{ borderBottom: "1px solid #F1F5F9" }}>
                  <div className="min-w-0">
                    <p className="font-semibold truncate" style={{ color: "#0F172A" }}>
                      {t.group === "weekly" ? t.title : (t.exam_name || t.title)}
                    </p>
                    <p style={{ color: "#94A3B8" }}>{[t.subject, shortDate(t.date)].filter(Boolean).join(" · ")}</p>
                  </div>
                  {m.absent ? (
                    <span className="font-semibold" style={{ color: "#94A3B8" }}>AB</span>
                  ) : (
                    <span className="shrink-0 font-semibold whitespace-nowrap">
                      <span style={{ color: "#0F172A" }}>{fmtMarks(m.marks)}/{fmtMarks(t.max_marks)}</span>
                      <span className="ml-2 px-1.5 py-0.5 rounded" style={{ background: c.bg, color: c.color }}>{m.percent}%</span>
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Grade band strip */}
      <div>
        <p className="text-[10px] font-bold uppercase tracking-widest mb-2" style={{ color: "#94A3B8" }}>Grade Bands</p>
        <div className="flex rounded-lg overflow-hidden text-center text-[10px] font-bold">
          {[
            { label: "A+ ≥90%", color: "#10B981", active: scored && pct >= 90 },
            { label: "A ≥75%",  color: "#06B6D4", active: scored && pct >= 75 && pct < 90 },
            { label: "B ≥60%",  color: "#6366F1", active: scored && pct >= 60 && pct < 75 },
            { label: "C ≥45%",  color: "#F59E0B", active: scored && pct >= 45 && pct < 60 },
            { label: "D <45%",  color: "#EF4444", active: scored && pct < 45 },
          ].map(b => (
            <div key={b.label} className="flex-1 py-1.5"
              style={{
                background: b.active ? b.color : `${b.color}22`,
                color: b.active ? "white" : b.color,
                transition: "all 0.3s",
              }}>
              {b.label}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ── Rank badge (gold / silver / bronze for 1–3) ─── */
// The medal emoji rendered as "?" on some machines; a coloured number always
// renders and still reads as a podium.
const RANK_STYLE = [
  { bg: "linear-gradient(135deg,#FCD34D,#F59E0B)", color: "white" },
  { bg: "linear-gradient(135deg,#E5E7EB,#9CA3AF)", color: "white" },
  { bg: "linear-gradient(135deg,#FDBA74,#EA580C)", color: "white" },
];
function RankBadge({ rank, size = "w-7 h-7 text-xs" }) {
  if (rank == null) return <span className="text-xs" style={{ color: "#CBD5E1" }}>—</span>;
  const st = RANK_STYLE[rank - 1] || { bg: "#F1F5F9", color: "#64748B" };
  return (
    <span className={`inline-flex items-center justify-center rounded-full font-bold ${size}`}
      style={{ background: st.bg, color: st.color }}>{rank}</span>
  );
}

/* ── Chip row ────────────────────────────────────── */
function Chips({ label, options, value, onChange }) {
  if (options.length <= 1) return null;
  return (
    <div className="flex items-center gap-2 flex-wrap" role="group" aria-label={label}>
      <span className="text-xs font-semibold" style={{ color: "#94A3B8" }}>{label}:</span>
      {options.map((o) => {
        const active = value === o.value;
        return (
          <button key={o.value} type="button" aria-pressed={active} onClick={() => onChange(o.value)}
            className="px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer transition-all"
            style={{ background: active ? "#6366F1" : "#EEF2FF", color: active ? "white" : "#6366F1",
                     border: `1px solid ${active ? "#6366F1" : "transparent"}` }}>
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/* ── Podium config ───────────────────────────────── */
const PODIUM_CONFIG = [
  { ring: "2px solid #F59E0B", bg: "linear-gradient(135deg,#FFFBEB,#FEF3C7)", textColor: "#D97706", size: "w-12 h-12" },
  { ring: "2px solid #9CA3AF", bg: "linear-gradient(135deg,#F9FAFB,#F3F4F6)", textColor: "#6B7280", size: "w-10 h-10" },
  { ring: "2px solid #F97316", bg: "linear-gradient(135deg,#FFF7ED,#FFEDD5)", textColor: "#EA580C", size: "w-9 h-9"  },
];

const initialsOf = (name) => name.split(" ").map(w => w[0]).slice(0, 2).join("");

// Sticky cells keep Student on the left and Average on the right in view
// while the test columns scroll sideways.
const STICKY_LEFT  = { position: "sticky", left: 0,  zIndex: 1 };
const STICKY_RIGHT = { position: "sticky", right: 0, zIndex: 1, boxShadow: "-6px 0 8px -6px rgba(15,23,42,0.12)" };

/* ── Main page ───────────────────────────────────── */
export default function ReportsPage() {
  const [report,          setReport]          = useState(null);
  const [isLoading,       setIsLoading]       = useState(true);
  const [search,          setSearch]          = useState("");
  const [page,            setPage]            = useState(1);
  const [section,         setSection]         = useState("");
  const [sortBy,          setSortBy]          = useState("rank");
  const [view,            setView]            = useState(null);   // null = first group that has tests
  const [subjectFilter,   setSubjectFilter]   = useState("");
  const [month,           setMonth]           = useState(null);   // weekly view; null = latest
  const [selectedId,      setSelectedId]      = useState(null);
  const [classAiText,     setClassAiText]     = useState(null);
  const [classAiLoading,  setClassAiLoading]  = useState(false);

  // The AI service treats "all" as "no subject filter" and anything else as
  // a name to match. An empty string would be matched literally, so send the
  // sentinel when the teacher has no subject on record.
  const subject = report?.subject || "all";

  const handleClassAnalytics = async () => {
    const token = localStorage.getItem("swais_faculty_token");
    setClassAiLoading(true);
    setClassAiText(null);
    try {
      const res = await fetch(`${API}/api/v1/analytics/class`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ subject }),
      });
      const data = await res.json();
      setClassAiText(data?.analysis || data?.message || JSON.stringify(data));
    } catch {
      setClassAiText("Failed to get AI analysis. Please try again.");
    } finally {
      setClassAiLoading(false);
    }
  };

  useEffect(() => {
    const token = localStorage.getItem("swais_faculty_token");
    if (!token) {
      setReport(null);
      setIsLoading(false);
      return;
    }
    fetch(withClass(`${API}/api/v1/reports`), { headers: { Authorization: `Bearer ${token}` } })
      .then(async (r) => {
        if (!r.ok) {
          const body = await r.json().catch(() => ({}));
          throw new Error(body.detail || `Error ${r.status}`);
        }
        return r.json();
      })
      .then(d => setReport(d))
      .catch(() => {
        // API unavailable — show empty state, no mock data
        setReport(null);
      })
      .finally(() => setIsLoading(false));
  }, []);

  const students = report?.students || [];
  const allTests = report?.tests || [];

  /* ── Which tests are on screen ─────────────────── */
  const subjects = [...new Set(allTests.map(t => t.subject).filter(Boolean))].sort();
  const tests = subjectFilter ? allTests.filter(t => t.subject === subjectFilter) : allTests;
  const viewOptions = VIEWS
    .map(v => ({ ...v, count: v.value === "all" ? tests.length : tests.filter(t => t.group === v.value).length }))
    .filter(v => v.value === "all" || v.count > 0);
  const activeView = viewOptions.some(v => v.value === view) ? view : (viewOptions[0]?.value || "all");
  const isGrid = activeView !== "all";

  const groupTests = isGrid ? tests.filter(t => t.group === activeView) : [];
  const months = activeView === "weekly" ? [...new Set(groupTests.map(monthKey))].sort().reverse() : [];
  const activeMonth = months.includes(month) ? month : months[0];
  const columns = activeView === "weekly" ? groupTests.filter(t => monthKey(t) === activeMonth) : groupTests;
  // In the PT / term views the weekly tests collapse into one summary column.
  const weeklyTests = isGrid && activeView !== "weekly" ? tests.filter(t => t.group === "weekly") : [];
  const showSubject = !subjectFilter && subjects.length > 1;
  const viewLabel = isGrid
    ? `${VIEWS.find(v => v.value === activeView)?.label}${activeView === "weekly" && activeMonth ? ` · ${monthLabel(activeMonth)}` : ""}`
    : "All tests";

  /* ── Each student's numbers for this view ──────── */
  const sections = [...new Set(students.map(s => (s.section || "").trim()).filter(Boolean))].sort();
  const sectionStudents = section ? students.filter(s => (s.section || "").trim() === section) : students;
  const scoredTests = isGrid ? columns : tests;
  const ranked = rank(sectionStudents.map(s => ({
    ...s,
    ...summarise(s, scoredTests),
    weekly: weeklyTests.length ? summarise(s, weeklyTests) : null,
  })));

  const q = search.trim().toLowerCase();
  const filtered = ranked
    .filter(s => !q || s.name.toLowerCase().includes(q) || String(s.roll_number).toLowerCase().includes(q))
    .sort((a, b) => {
      if (sortBy === "name") return a.name.localeCompare(b.name);
      return (a.rank ?? 1e9) - (b.rank ?? 1e9);
    });

  const top3 = ranked.filter(s => s.rank != null).slice(0, 3);
  const weeklyClassAvg = averageOf(filtered.map(s => ({ avg: s.weekly?.avg ?? null })));
  const selected = selectedId != null ? ranked.find(s => s.student_id === selectedId) : null;

  const totalPages = Math.max(1, Math.ceil(filtered.length / PER_PAGE));
  const safePage   = Math.min(page, totalPages);
  const visible    = filtered.slice((safePage - 1) * PER_PAGE, safePage * PER_PAGE);

  const resetPage = (fn) => (v) => { fn(v); setPage(1); };
  const handleSelect = (s) => setSelectedId(prev => (prev === s.student_id ? null : s.student_id));

  const th = "px-3 py-3 text-[10px] font-bold uppercase tracking-widest whitespace-nowrap";
  const headBg = "#EEF2FF";

  return (
    <div className="max-w-7xl mx-auto space-y-6 animate-fade-in">

      {/* Header */}
      <div>
        <div className="flex items-center gap-2 mb-0.5">
          <div className="w-8 h-8 rounded-lg ai-gradient flex items-center justify-center">
            <svg className="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
            </svg>
          </div>
          <h1 className="text-2xl font-bold" style={{ color: "#F1F5F9", fontFamily: "var(--font-space-grotesk)" }}>Reports</h1>
        </div>
        <div className="flex items-center justify-between pl-10">
          <p className="text-sm" style={{ color: "#94A3B8" }}>
            {report?.class_name ? `Class ${report.class_name}` : ""}{report?.section ? ` — Section ${report.section}` : ""} &nbsp;·&nbsp;
            <span className="font-semibold" style={{ color: "#6366F1" }}>{allTests.length}</span> tests ·{" "}
            <span className="font-semibold" style={{ color: "#6366F1" }}>{report?.total_students || 0}</span> students
            &nbsp;·&nbsp; <span className="text-xs">Click a student to see all their marks</span>
          </p>
          <button onClick={handleClassAnalytics} disabled={classAiLoading}
            className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg cursor-pointer transition-all shrink-0"
            style={{ color: "white", background: classAiLoading ? "#A5B4FC" : "linear-gradient(135deg,#6366F1,#8B5CF6)" }}>
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
            </svg>
            {classAiLoading ? "Analysing…" : "Class AI Analysis"}
          </button>
        </div>
        {classAiText && <div className="pl-10"><AIInsightsPanel text={classAiText} onClose={() => setClassAiText(null)} /></div>}
      </div>

      {isLoading ? (
        <div className="flex flex-col items-center py-16 gap-3">
          <div className="w-10 h-10 rounded-full ai-gradient animate-pulse" />
          <p className="text-sm" style={{ color: "#94A3B8" }}>Loading report…</p>
        </div>
      ) : allTests.length === 0 ? (
        /* No tests recorded — a podium here would award medals for nothing. */
        <div className="bg-white rounded-2xl p-8 text-center"
          style={{ border: "1px solid rgba(99,102,241,0.12)" }}>
          <p className="text-sm font-semibold mb-1" style={{ color: "#0F172A" }}>No assessments recorded yet</p>
          <p className="text-xs" style={{ color: "#94A3B8" }}>
            Ranks, averages and marks appear here once assessments are recorded for this class.
          </p>
        </div>
      ) : (
        <>
          {/* ── Spotlight OR Podium ─────────────────────── */}
          {selected ? (
            <StudentSpotlight
              student={selected}
              tests={tests}
              viewLabel={viewLabel}
              subject={subject}
              onBack={() => setSelectedId(null)}
            />
          ) : (
            top3.length >= 1 && (
              <div className="grid grid-cols-3 gap-4">
                {[1, 0, 2].map((origIdx, podiumPos) => {
                  const s = top3[origIdx];
                  if (!s) return <div key={podiumPos} />;
                  const cfg = PODIUM_CONFIG[origIdx];
                  return (
                    <button key={s.student_id}
                      onClick={() => handleSelect(s)}
                      className="flex flex-col items-center text-center p-5 rounded-2xl transition-all cursor-pointer"
                      style={{ background: cfg.bg, border: cfg.ring, boxShadow: origIdx === 0 ? "0 8px 24px rgba(245,158,11,0.2)" : "none" }}
                      onMouseEnter={e => { e.currentTarget.style.transform = "translateY(-3px)"; }}
                      onMouseLeave={e => { e.currentTarget.style.transform = "translateY(0)"; }}>
                      <span className="mb-2"><RankBadge rank={s.rank} size="w-8 h-8 text-sm" /></span>
                      <div className={`${cfg.size} rounded-full flex items-center justify-center font-bold text-white mb-2 shrink-0`}
                        style={{ background: "linear-gradient(135deg,#6366F1,#8B5CF6)" }}>
                        {initialsOf(s.name)}
                      </div>
                      <p className="text-xs font-bold leading-tight mb-0.5" style={{ color: "#0F172A" }}>{s.name}</p>
                      <p className="text-[10px] font-mono mb-1.5" style={{ color: "#94A3B8" }}>{s.roll_number}</p>
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-bold"
                        style={{ background: "white", color: cfg.textColor, border: `1px solid ${cfg.textColor}40` }}>
                        {s.avg}%
                      </span>
                    </button>
                  );
                })}
              </div>
            )
          )}

          {/* ── Filters ─────────────────────────────────── */}
          <div className="bg-white rounded-2xl p-4 space-y-3" style={{ border: "1px solid rgba(99,102,241,0.1)" }}>
            <Chips label="Exam" value={activeView} onChange={resetPage(setView)}
              options={viewOptions.map(v => ({ value: v.value, label: `${v.label} · ${v.count}` }))} />
            {activeView === "weekly" && (
              <Chips label="Month" value={activeMonth} onChange={resetPage(setMonth)}
                options={months.map(m => ({ value: m, label: monthLabel(m) }))} />
            )}
            <Chips label="Subject" value={subjectFilter} onChange={resetPage(setSubjectFilter)}
              options={[{ value: "", label: "All subjects" }, ...subjects.map(x => ({ value: x, label: x }))]} />
            <SectionFilter students={students} value={section} onChange={resetPage(setSection)} />
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4" style={{ color: "#94A3B8" }}
                  fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0" />
                </svg>
                <input
                  value={search}
                  onChange={e => { setSearch(e.target.value); setPage(1); }}
                  placeholder="Search student by name or roll…"
                  className="w-full pl-9 pr-4 py-2.5 text-sm rounded-xl focus:outline-none transition-all"
                  style={{ border: "1.5px solid #E2E8F0", background: "white", color: "#0F172A" }}
                />
              </div>
              <Select
                value={sortBy}
                onChange={(value) => { setSortBy(value); setPage(1); }}
                options={[
                  { value: "rank", label: "Sort by Rank" },
                  { value: "name", label: "Sort by Name" },
                ]}
                aria-label="Sort students"
              />
            </div>
          </div>

          {/* ── Table ───────────────────────────────────── */}
          <div className="bg-white rounded-2xl overflow-hidden" style={{ border: "1px solid rgba(99,102,241,0.1)" }}>
            {isGrid && columns.length === 0 ? (
              <p className="text-sm text-center py-10" style={{ color: "#94A3B8" }}>No tests in this view.</p>
            ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm" style={{ borderCollapse: "separate", borderSpacing: 0 }}>
                <thead>
                  <tr style={{ background: headBg }}>
                    <th className={`${th} text-center w-12`} style={{ color: "#6366F1" }}>#</th>
                    <th className={`${th} text-left`} style={{ color: "#6366F1", ...STICKY_LEFT, background: headBg }}>Student</th>
                    {sections.length > 1 && <th className={`${th} text-center`} style={{ color: "#6366F1" }}>Sec</th>}
                    {isGrid ? (
                      <>
                        {columns.map(t => {
                          const l = testLabel(t, showSubject);
                          return (
                            <th key={t.assessment_id} className="px-3 py-2.5 text-center min-w-[104px]" style={{ color: "#6366F1" }}
                              title={[t.title, t.subject, t.date].filter(Boolean).join(" · ")}>
                              <span className="block text-[11px] font-bold truncate max-w-[140px] mx-auto">{l.name}</span>
                              <span className="block text-[10px] font-medium normal-case" style={{ color: "#A5B4FC" }}>{l.sub}</span>
                            </th>
                          );
                        })}
                        {weeklyTests.length > 0 && (
                          <th className="px-3 py-2.5 text-center min-w-[110px]" style={{ color: "#6366F1" }}>
                            <span className="block text-[11px] font-bold">Weekly</span>
                            <span className="block text-[10px] font-medium" style={{ color: "#A5B4FC" }}>{weeklyTests.length} tests · avg</span>
                          </th>
                        )}
                      </>
                    ) : (
                      <>
                        <th className={`${th} text-center`} style={{ color: "#6366F1" }}>Tests</th>
                        <th className={`${th} text-left`} style={{ color: "#6366F1" }}>Best</th>
                        <th className={`${th} text-left`} style={{ color: "#6366F1" }}>Lowest</th>
                      </>
                    )}
                    <th className={`${th} text-left w-44`} style={{ color: "#6366F1", ...STICKY_RIGHT, background: headBg }}>Average</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map(s => {
                    const isActive = selectedId === s.student_id;
                    const rowBg = isActive ? "#F5F7FF" : "white";
                    return (
                      <tr key={s.student_id} onClick={() => handleSelect(s)} className="cursor-pointer"
                        style={{ background: rowBg }}>
                        <td className="px-3 py-3 text-center" style={{ borderBottom: "1px solid #F1F5F9" }}>
                          <RankBadge rank={s.rank} />
                        </td>
                        <td className="px-3 py-3" style={{ borderBottom: "1px solid #F1F5F9", ...STICKY_LEFT, background: rowBg,
                          borderLeft: isActive ? "3px solid #6366F1" : "3px solid transparent" }}>
                          <div className="flex items-center gap-2.5 min-w-[150px]">
                            <div className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0"
                              style={{ background: "linear-gradient(135deg,#6366F1,#8B5CF6)" }}>{initialsOf(s.name)}</div>
                            <div className="min-w-0">
                              <p className="font-semibold truncate" style={{ color: "#0F172A" }}>{s.name}</p>
                              <p className="text-xs font-mono" style={{ color: "#94A3B8" }}>{s.roll_number}</p>
                            </div>
                          </div>
                        </td>
                        {sections.length > 1 && (
                          <td className="px-3 py-3 text-center text-xs font-semibold" style={{ color: "#7C3AED", borderBottom: "1px solid #F1F5F9" }}>
                            {s.section || "—"}
                          </td>
                        )}
                        {isGrid ? (
                          <>
                            {columns.map(t => {
                              const m = s.byTest.get(t.assessment_id);
                              const c = scoreColor(m?.percent);
                              return (
                                <td key={t.assessment_id} className="px-3 py-3 text-center whitespace-nowrap" style={{ borderBottom: "1px solid #F1F5F9" }}
                                  title={m && !m.absent ? `${fmtMarks(m.marks)} / ${fmtMarks(t.max_marks)}` : undefined}>
                                  {!m ? <span style={{ color: "#CBD5E1" }}>—</span>
                                    : m.absent ? <span className="text-xs font-semibold" style={{ color: "#94A3B8" }}>AB</span>
                                    : (
                                      <>
                                        <span className="font-semibold" style={{ color: "#0F172A" }}>{fmtMarks(m.marks)}</span>
                                        <span className="ml-1.5 px-1.5 py-0.5 rounded text-[11px] font-semibold"
                                          style={{ background: c.bg, color: c.color }}>{m.percent}%</span>
                                      </>
                                    )}
                                </td>
                              );
                            })}
                            {weeklyTests.length > 0 && (
                              <td className="px-3 py-3 text-center whitespace-nowrap text-xs" style={{ borderBottom: "1px solid #F1F5F9" }}>
                                {s.weekly?.avg != null ? (
                                  <span className="font-semibold" style={{ color: scoreColor(s.weekly.avg).color }}>
                                    {s.weekly.avg}% <span style={{ color: "#A5B4FC" }}>▸</span>
                                  </span>
                                ) : <span style={{ color: "#CBD5E1" }}>—</span>}
                              </td>
                            )}
                          </>
                        ) : (
                          <>
                            <td className="px-3 py-3 text-center text-xs" style={{ color: "#64748B", borderBottom: "1px solid #F1F5F9" }}>
                              {s.taken}{s.absent ? <span style={{ color: "#94A3B8" }}> · {s.absent} AB</span> : null}
                            </td>
                            {[s.best, s.low].map((b, i) => (
                              <td key={i} className="px-3 py-3 text-xs whitespace-nowrap" style={{ borderBottom: "1px solid #F1F5F9" }}
                                title={b ? `${fmtMarks(b.mark.marks)} / ${fmtMarks(b.test.max_marks)}` : undefined}>
                                {b ? (
                                  <>
                                    <span className="font-semibold" style={{ color: scoreColor(b.mark.percent).color }}>{b.mark.percent}%</span>
                                    <span className="ml-1.5" style={{ color: "#94A3B8" }}>
                                      {b.test.group === "weekly" ? b.test.title : (b.test.exam_name || b.test.title)}
                                    </span>
                                  </>
                                ) : <span style={{ color: "#CBD5E1" }}>—</span>}
                              </td>
                            ))}
                          </>
                        )}
                        <td className="px-3 py-3" style={{ borderBottom: "1px solid #F1F5F9", ...STICKY_RIGHT, background: rowBg }}>
                          <PercentBar value={s.avg} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                {isGrid && filtered.length > 0 && (
                  <tfoot>
                    <tr style={{ background: "#F8FAFC" }}>
                      <td />
                      <td className="px-3 py-3 text-xs font-bold" style={{ color: "#475569", ...STICKY_LEFT, background: "#F8FAFC" }}>
                        Class average
                      </td>
                      {sections.length > 1 && <td />}
                      {columns.map(t => {
                        const a = testAverage(filtered, t);
                        return (
                          <td key={t.assessment_id} className="px-3 py-3 text-center text-xs font-bold"
                            style={{ color: scoreColor(a).color }}>{a != null ? `${a}%` : "—"}</td>
                        );
                      })}
                      {weeklyTests.length > 0 && (
                        <td className="px-3 py-3 text-center text-xs font-bold" style={{ color: "#475569" }}>
                          {weeklyClassAvg != null ? `${weeklyClassAvg}%` : "—"}
                        </td>
                      )}
                      <td className="px-3 py-3 text-xs font-bold" style={{ color: "#475569", ...STICKY_RIGHT, background: "#F8FAFC" }}>
                        {averageOf(filtered) != null ? `${averageOf(filtered)}%` : "—"}
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
            )}
          </div>

          {filtered.length > 0 && (
            <div className="bg-white rounded-2xl" style={{ border: "1px solid rgba(99,102,241,0.1)" }}>
              <Pagination
                page={safePage}
                totalPages={totalPages}
                total={filtered.length}
                perPage={PER_PAGE}
                onChange={setPage}
                noun="students"
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}
