"use client";

/**
 * Entire Class correction.
 *
 * The scanner marks one student's paper per call — every page it is sent is
 * read as the same student. So a class is marked here one paper at a time:
 * the teacher uploads one PDF (or photo set) per student, each goes to
 * /corrections/scan on its own, a few at once, and the roll number the
 * scanner reads off the sheet picks the student. Nothing is saved until the
 * teacher has checked the grid; then the whole class is written in one call,
 * to the same tables Marks Entry uses.
 */

import { useMemo, useRef, useState } from "react";

const PARALLEL = 3;
const PAGE_SIZE = 5;

const norm = (v) => String(v ?? "").trim().replace(/^0+(?=\d)/, "").toLowerCase();

export default function ClassCorrection({
  api, getToken, withClass,
  students, questions, totalMarks, paperFile,
  subjectName, classLevel, chapterName, testType, testTypeLabel, examId,
  scanMode, needsSubject, examMissing,
}) {
  const [files, setFiles]       = useState([]);
  // "bundle": the whole class scanned as one PDF. "each": one file per student.
  const [uploadMode, setUploadMode] = useState("bundle");
  const [splitting, setSplitting] = useState(false);
  const [splitError, setSplitError] = useState("");
  const [rows, setRows]         = useState([]);   // one per uploaded paper
  const [running, setRunning]   = useState(false);
  const [absent, setAbsent]     = useState({});   // student_id -> true, for students with no paper
  const [saving, setSaving]     = useState(false);
  const [saveError, setSaveError] = useState("");
  const [saved, setSaved]       = useState(null);
  const cancelled = useRef(false);
  const [page, setPage] = useState(0);

  // Opens one student's own pages, so the teacher can check the marks against the paper.
  const viewPaper = (file) => {
    const url = URL.createObjectURL(file);
    window.open(url, "_blank", "noopener");
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };

  const byRoll = useMemo(() => {
    const map = {};
    students.forEach((s) => { if (s.roll_no != null) map[norm(s.roll_no)] = s; });
    return map;
  }, [students]);

  const scanOne = async (file) => {
    const fd = new FormData();
    fd.append("answer_sheets", file);
    fd.append("mode", scanMode);
    if (paperFile) fd.append("question_paper_file", paperFile);
    if (questions.length) {
      fd.append("question_paper_json", JSON.stringify(questions));
      fd.append("max_marks", String(totalMarks));
    }
    if (subjectName) fd.append("subject", subjectName);
    if (classLevel) fd.append("class_level", classLevel);
    const token = getToken();
    const res = await fetch(`${api}/api/v1/corrections/scan`, {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: fd,
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body?.detail || `HTTP ${res.status}`);
    return (body && typeof body.evaluation === "object" && body.evaluation) ? body.evaluation : body;
  };

  const update = (i, patch) => setRows((prev) => prev.map((r, k) => (k === i ? { ...r, ...patch } : r)));

  /* One class PDF -> one PDF per student. The API asks the AI whose paper
     each page is and cuts the PDF there; the parts then go through the same
     one-student scan as separately uploaded files. */
  const splitBundle = async (file) => {
    const fd = new FormData();
    fd.append("bundle", file);
    const token = getToken();
    const res = await fetch(`${api}/api/v1/corrections/split-class`, {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: fd,
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body?.detail || `HTTP ${res.status}`);
    return (body.papers || []).map((p, i) => {
      const bytes = Uint8Array.from(atob(p.pdf_base64), (c) => c.charCodeAt(0));
      const pages = p.pages.length > 1 ? `pages ${p.pages[0]}–${p.pages[p.pages.length - 1]}` : `page ${p.pages[0]}`;
      return new File([bytes], `Paper ${i + 1} (${pages})`, { type: "application/pdf" });
    });
  };

  const markAll = async () => {
    if (!files.length || running || splitting) return;
    cancelled.current = false;
    setSaved(null);
    setSaveError("");
    setSplitError("");
    let papers = files;
    if (uploadMode === "bundle") {
      setSplitting(true);
      try {
        papers = await splitBundle(files[0]);
      } catch (err) {
        setSplitError(err.message || "Could not split the class PDF.");
        return;
      } finally {
        setSplitting(false);
      }
      if (!papers.length) { setSplitError("No student papers were found in that PDF."); return; }
    }
    const initial = papers.map((f) => ({
      file: f, fileName: f.name, status: "queued",
      detectedName: "", detectedRoll: "", studentId: "", marks: "", max: totalMarks || "",
      feedback: "", error: "",
    }));
    setRows(initial);
    setPage(0);
    setRunning(true);

    let next = 0;
    const taken = new Set();
    const worker = async () => {
      while (!cancelled.current && next < initial.length) {
        const i = next++;
        update(i, { status: "running" });
        try {
          const data = await scanOne(initial[i].file);
          const who = data.student_details || {};
          const sum = data.summary || {};
          const match = byRoll[norm(who.detected_roll_no)];
          const studentId = match && !taken.has(match.student_id) ? String(match.student_id) : "";
          if (studentId) taken.add(match.student_id);
          update(i, {
            status: "done",
            detectedName: who.detected_name || "",
            detectedRoll: who.detected_roll_no || "",
            studentId,
            marks: sum.ai_total_marks ?? "",
            max: Number(sum.max_marks) || totalMarks || "",
            feedback: sum.overall_feedback || "",
          });
        } catch (err) {
          update(i, { status: "error", error: err.message || "Could not read this paper." });
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(PARALLEL, initial.length) }, worker));
    setRunning(false);
  };

  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const shown = rows
    .map((r, i) => ({ r, i }))
    .slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);
  const done = rows.filter((r) => r.status === "done").length;
  const failed = rows.filter((r) => r.status === "error").length;
  const finished = rows.length > 0 && !running;

  const maxMarks = useMemo(() => {
    const m = rows.find((r) => r.status === "done" && Number(r.max) > 0);
    return Number(m?.max) || Number(totalMarks) || 0;
  }, [rows, totalMarks]);

  const assigned = rows.filter((r) => r.status === "done" && r.studentId);
  const assignedIds = assigned.map((r) => r.studentId);
  const duplicates = assignedIds.filter((id, i) => assignedIds.indexOf(id) !== i);
  const withoutPaper = students.filter((s) => !assignedIds.includes(String(s.student_id)));
  const badMarks = assigned.filter((r) => r.marks === "" || isNaN(Number(r.marks)) || Number(r.marks) < 0 || Number(r.marks) > maxMarks);
  const absentCount = withoutPaper.filter((s) => absent[s.student_id]).length;
  const unassigned = rows.filter((r) => r.status === "done" && !r.studentId).length;

  const canSave = finished && assigned.length > 0 && duplicates.length === 0 && badMarks.length === 0
    && maxMarks > 0 && !saving && !saved && !examMissing;

  const saveAll = async () => {
    if (!canSave) return;
    setSaving(true);
    setSaveError("");
    try {
      const marks = [
        ...assigned.map((r) => ({ student_id: Number(r.studentId), marks_obtained: Number(r.marks), is_absent: false })),
        ...withoutPaper.filter((s) => absent[s.student_id])
          .map((s) => ({ student_id: Number(s.student_id), marks_obtained: null, is_absent: true })),
      ];
      const token = getToken();
      const res = await fetch(withClass(`${api}/api/v1/corrections/save-class`), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({
          title: `${testTypeLabel} — ${chapterName || subjectName || "paper"}`,
          subject: subjectName || null,
          assessment_type: testType,
          assessment_date: new Date().toLocaleDateString("en-CA"),
          max_marks: maxMarks,
          exam_id: examId ? Number(examId) : null,
          marks,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.detail || `Error ${res.status}`);
      setSaved(data);
    } catch (err) {
      setSaveError(err.message || "Could not save the marks.");
    } finally {
      setSaving(false);
    }
  };

  const label = { color: "#64748B" };
  const cell = "px-2 py-2 text-xs align-middle";

  return (
    <div className="space-y-3">
      <div>
        <label className="text-xs font-semibold block mb-2" style={label}>Answer sheets</label>
        <div className="flex gap-2 mb-2.5">
          {[
            { id: "bundle", label: "One PDF — whole class" },
            { id: "each",   label: "One file per student" },
          ].map((o) => (
            <button key={o.id} type="button" disabled={running || splitting}
              onClick={() => { setUploadMode(o.id); setFiles([]); setRows([]); setSaved(null); setSplitError(""); }}
              className="flex-1 py-2 px-3 rounded-xl text-xs font-semibold cursor-pointer disabled:cursor-not-allowed"
              style={{
                background: uploadMode === o.id ? "#EEF2FF" : "#F8FAFC",
                border: `1px solid ${uploadMode === o.id ? "#6366F1" : "#E2E8F0"}`,
                color: uploadMode === o.id ? "#6366F1" : "#64748B",
              }}>
              {o.label}
            </button>
          ))}
        </div>
        <label className="flex items-center justify-center gap-2 w-full py-4 rounded-xl cursor-pointer text-sm font-semibold"
          style={{ border: "1.5px dashed #C7D2FE", color: "#6366F1", background: "#F8FAFC" }}>
          📄 {files.length
            ? (uploadMode === "bundle" ? `${files[0].name} — replace` : `${files.length} paper${files.length > 1 ? "s" : ""} selected — replace`)
            : (uploadMode === "bundle" ? "Upload the class's answer sheets (one PDF)" : "Upload one file per student")}
          <input key={uploadMode} type="file" multiple={uploadMode === "each"}
            accept={uploadMode === "bundle" ? "application/pdf" : "application/pdf,image/jpeg,image/png,image/webp"}
            className="hidden" disabled={running || splitting}
            onChange={(e) => { setFiles(Array.from(e.target.files || [])); setRows([]); setSaved(null); setSplitError(""); }} />
        </label>
        <p className="text-[11px] mt-1.5" style={{ color: "#94A3B8" }}>
          {uploadMode === "bundle"
            ? "Scan the papers one student after another. Each student's paper is found by the name / roll number on its first page, then marked on its own."
            : "Each file is marked as one student."}
          {" "}The roll number on the sheet picks the student; you can change it below.
        </p>
      </div>

      {files.length > 0 && rows.length === 0 && (
        <>
          <button onClick={markAll} disabled={needsSubject || examMissing || splitting}
            className="w-full py-3 rounded-xl text-sm font-semibold text-white cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            style={{ background: "linear-gradient(135deg,#10B981,#06B6D4)" }}>
            {splitting ? "Finding each student's paper…"
              : uploadMode === "bundle" ? "Mark the whole class →" : `Mark all ${files.length} papers →`}
          </button>
          {splitError && <p className="text-xs" style={{ color: "#DC2626" }}>{splitError}</p>}
          {needsSubject && <p className="text-xs" style={{ color: "#B45309" }}>Choose the subject above first.</p>}
          {examMissing && <p className="text-xs" style={{ color: "#B45309" }}>Choose which exam this is.</p>}
        </>
      )}

      {rows.length > 0 && (
        <div className="rounded-xl p-3" style={{ background: "#F8FAFC", border: "1px solid #E2E8F0" }}>
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold" style={{ color: "#475569" }}>
              {running ? `Marking… ${done + failed} of ${rows.length}` : `${done} of ${rows.length} papers marked`}
              {failed > 0 && <span style={{ color: "#DC2626" }}> · {failed} failed</span>}
            </span>
            {running && (
              <button onClick={() => { cancelled.current = true; }} className="text-xs font-semibold cursor-pointer" style={{ color: "#DC2626" }}>
                Stop
              </button>
            )}
          </div>
          <div className="h-1.5 rounded-full overflow-hidden mb-3" style={{ background: "#E0E7FF" }}>
            <div className="h-full rounded-full transition-all" style={{ width: `${((done + failed) / rows.length) * 100}%`, background: "linear-gradient(90deg,#10B981,#06B6D4)" }} />
          </div>
          {running && <p className="text-[11px] mb-2" style={{ color: "#94A3B8" }}>Keep this page open until marking finishes.</p>}

          <div className="overflow-x-auto bg-white rounded-lg" style={{ border: "1px solid #E2E8F0" }}>
            <table className="w-full">
              <thead>
                <tr style={{ background: "#F1F5F9", color: "#475569" }}>
                  <th className={`${cell} text-left`}>Paper</th>
                  <th className={`${cell} text-left`}>Read on sheet</th>
                  <th className={`${cell} text-left`}>Student</th>
                  <th className={`${cell} text-left`}>Marks</th>
                </tr>
              </thead>
              <tbody>
                {shown.map(({ r, i }) => {
                  const dup = r.studentId && duplicates.includes(r.studentId);
                  return (
                    <tr key={i} style={{ borderTop: "1px solid #F1F5F9", color: "#0F172A" }}>
                      <td className={cell} style={{ maxWidth: 160 }}>
                        <div className="truncate" title={r.fileName}>{r.fileName}</div>
                        <button type="button" onClick={() => viewPaper(r.file)}
                          className="text-[11px] font-semibold cursor-pointer" style={{ color: "#6366F1" }}>
                          View answer sheet ↗
                        </button>
                        {r.status === "queued" && <span style={{ color: "#94A3B8" }}>Waiting</span>}
                        {r.status === "running" && <span style={{ color: "#6366F1" }}>Reading…</span>}
                        {r.status === "error" && <span style={{ color: "#DC2626" }}>{r.error}</span>}
                      </td>
                      <td className={cell} style={{ color: "#64748B" }}>
                        {r.status === "done" ? `${r.detectedName || "—"}${r.detectedRoll ? ` · roll ${r.detectedRoll}` : ""}` : ""}
                      </td>
                      <td className={cell}>
                        {r.status === "done" && (
                          <select value={r.studentId} disabled={!!saved}
                            onChange={(e) => update(i, { studentId: e.target.value })}
                            className="px-2 py-1 rounded-lg text-xs"
                            style={{ border: `1px solid ${dup || !r.studentId ? "#FCA5A5" : "#E2E8F0"}`, color: "#0F172A", maxWidth: 200 }}>
                            <option value="">— pick student —</option>
                            {students.map((s) => (
                              <option key={s.student_id} value={String(s.student_id)}>{s.roll_no}. {s.full_name}</option>
                            ))}
                          </select>
                        )}
                        {dup && <div className="text-[10px] mt-0.5" style={{ color: "#DC2626" }}>Same student on two papers</div>}
                      </td>
                      <td className={cell}>
                        {r.status === "done" && (
                          <span className="whitespace-nowrap">
                            <input type="number" min={0} max={maxMarks} step="0.5" value={r.marks} disabled={!!saved}
                              onChange={(e) => update(i, { marks: e.target.value })}
                              className="w-16 px-2 py-1 rounded-lg text-xs"
                              style={{ border: "1px solid #E2E8F0", color: "#0F172A" }} />
                            <span style={{ color: "#94A3B8" }}> / {maxMarks}</span>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {pageCount > 1 && (
            <div className="flex items-center justify-between mt-2 text-xs" style={{ color: "#475569" }}>
              <span>
                Showing {page * PAGE_SIZE + 1}–{Math.min(rows.length, (page + 1) * PAGE_SIZE)} of {rows.length} papers
              </span>
              <div className="flex items-center gap-1">
                <button type="button" disabled={page === 0} onClick={() => setPage((p) => p - 1)}
                  className="px-2.5 py-1 rounded-lg cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  style={{ border: "1px solid #E2E8F0", background: "white" }}>‹ Prev</button>
                {Array.from({ length: pageCount }, (_, k) => {
                  const hasIssue = rows.slice(k * PAGE_SIZE, (k + 1) * PAGE_SIZE).some(
                    (r) => r.status === "error" || (r.status === "done" && (!r.studentId || duplicates.includes(r.studentId))));
                  return (
                    <button key={k} type="button" onClick={() => setPage(k)}
                      className="w-7 py-1 rounded-lg cursor-pointer font-semibold"
                      title={hasIssue ? "Something on this page needs a look" : undefined}
                      style={{
                        border: `1px solid ${k === page ? "#6366F1" : hasIssue ? "#FCA5A5" : "#E2E8F0"}`,
                        background: k === page ? "#EEF2FF" : "white",
                        color: k === page ? "#6366F1" : hasIssue ? "#DC2626" : "#475569",
                      }}>{k + 1}</button>
                  );
                })}
                <button type="button" disabled={page >= pageCount - 1} onClick={() => setPage((p) => p + 1)}
                  className="px-2.5 py-1 rounded-lg cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  style={{ border: "1px solid #E2E8F0", background: "white" }}>Next ›</button>
              </div>
            </div>
          )}

          {finished && withoutPaper.length > 0 && (
            <div className="mt-3">
              <p className="text-xs font-semibold mb-1.5" style={{ color: "#475569" }}>
                No paper for {withoutPaper.length} student{withoutPaper.length > 1 ? "s" : ""} — tick to record as absent, or leave them out:
              </p>
              <div className="flex flex-wrap gap-1.5">
                {withoutPaper.map((s) => (
                  <label key={s.student_id} className="flex items-center gap-1.5 text-xs px-2 py-1 rounded-lg cursor-pointer"
                    style={{ background: absent[s.student_id] ? "#FEF2F2" : "white", border: "1px solid #E2E8F0", color: "#334155" }}>
                    <input type="checkbox" checked={!!absent[s.student_id]} disabled={!!saved}
                      onChange={() => setAbsent((a) => ({ ...a, [s.student_id]: !a[s.student_id] }))} />
                    {s.roll_no}. {s.full_name} {absent[s.student_id] ? "— Absent" : ""}
                  </label>
                ))}
              </div>
            </div>
          )}

          {finished && (
            <div className="mt-3 space-y-2">
              {unassigned > 0 && (
                <p className="text-xs" style={{ color: "#B45309" }}>
                  {unassigned} paper{unassigned > 1 ? "s have" : " has"} no student picked and will not be saved.
                </p>
              )}
              {badMarks.length > 0 && (
                <p className="text-xs" style={{ color: "#DC2626" }}>Some marks are empty or outside 0–{maxMarks}.</p>
              )}
              {saveError && <p className="text-xs" style={{ color: "#DC2626" }}>{saveError}</p>}
              {saved ? (
                <p className="text-sm font-semibold p-3 rounded-xl" style={{ background: "#ECFDF5", color: "#047857" }}>
                  ✓ Saved {saved.saved} student{saved.saved === 1 ? "" : "s"}
                  {saved.created ? "" : " to the existing test for this exam"}. They now show in Marks Entry and the reports.
                </p>
              ) : (
                <button onClick={saveAll} disabled={!canSave}
                  className="w-full py-3 rounded-xl text-sm font-bold text-white cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  style={{ background: "linear-gradient(135deg,#6366F1,#8B5CF6)" }}>
                  {saving ? "Saving…" : `Save all — ${assigned.length} student${assigned.length === 1 ? "" : "s"}${
                    absentCount ? ` + ${absentCount} absent` : ""}`}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
