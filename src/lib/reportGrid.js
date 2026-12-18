// Pure helpers for the Reports marks grid. No React here, so the maths can be
// read (and checked) on its own.

// Filter chips, in the order they appear. Each test arrives from the API with
// one of these groups (see _group in the backend's reports endpoint).
export const VIEWS = [
  { value: "pt",     label: "PT tests" },
  { value: "term",   label: "Term exams" },
  { value: "weekly", label: "Weekly tests" },
  { value: "other",  label: "Other" },
  { value: "all",    label: "All tests" },
];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const monthKey = (test) => (test.date ? test.date.slice(0, 7) : "undated");

export function monthLabel(key) {
  if (key === "undated") return "No date";
  const [y, m] = key.split("-");
  return `${MONTHS[Number(m) - 1]} ${y}`;
}

export const shortDate = (iso) => {
  if (!iso) return "";
  const [, m, d] = iso.split("-");
  return `${Number(d)} ${MONTHS[Number(m) - 1]}`;
};

// Green 80%+, amber 50–79%, red below 50%.
export function scoreColor(pct) {
  if (pct == null) return { color: "#94A3B8", bg: "#F8FAFC" };
  if (pct >= 80) return { color: "#059669", bg: "#ECFDF5" };
  if (pct >= 50) return { color: "#D97706", bg: "#FFFBEB" };
  return { color: "#DC2626", bg: "#FEF2F2" };
}

const fmt = (n) => (n == null ? "—" : Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10));
export const fmtMarks = fmt;

const mean = (xs) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);

// One student's numbers over a set of tests: the average of each test's
// percentage, so a test out of 50 and one out of 100 weigh the same.
export function summarise(student, tests) {
  const byTest = new Map((student.marks || []).map((m) => [m.assessment_id, m]));
  const scored = [];
  let absent = 0;
  for (const t of tests) {
    const m = byTest.get(t.assessment_id);
    if (!m) continue;
    if (m.absent || m.percent == null) { absent += 1; continue; }
    scored.push({ test: t, mark: m });
  }
  const pcts = scored.map((s) => s.mark.percent);
  const best = scored.reduce((b, s) => (!b || s.mark.percent > b.mark.percent ? s : b), null);
  const low  = scored.reduce((b, s) => (!b || s.mark.percent < b.mark.percent ? s : b), null);
  return { avg: mean(pcts), taken: scored.length, absent, best, low, byTest };
}

// Rank on the average of the view, best first; students with nothing to
// average are listed last and not ranked.
export function rank(rows) {
  const sorted = [...rows].sort((a, b) =>
    (b.avg ?? -1) - (a.avg ?? -1) || String(a.roll_number).localeCompare(String(b.roll_number), undefined, { numeric: true })
  );
  return sorted.map((r, i) => ({ ...r, rank: r.avg == null ? null : i + 1 }));
}

// Class average of one test over the students on screen, as a percentage.
export function testAverage(rows, test) {
  return mean(rows
    .map((r) => r.byTest.get(test.assessment_id))
    .filter((m) => m && !m.absent && m.percent != null)
    .map((m) => m.percent));
}

export const averageOf = (rows) => mean(rows.map((r) => r.avg).filter((x) => x != null));

// Column heading for a test. PT and term tests are named by the exam; weekly
// tests all share "Weekly test", so they are named by their own title + date.
export function testLabel(test, showSubject) {
  const weekly = test.group === "weekly";
  const name = weekly ? (test.title || test.exam_name || "Test") : (test.exam_name || test.title || "Test");
  const parts = [];
  if (showSubject && test.subject) parts.push(test.subject);
  if (weekly && test.date) parts.push(shortDate(test.date));
  parts.push(`/${fmt(test.max_marks)}`);
  return { name, sub: parts.join(" · ") };
}
