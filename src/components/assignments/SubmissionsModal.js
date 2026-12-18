"use client";

/**
 * SubmissionsModal — who an assignment went to, and what each of them turned in.
 *
 * The dashboard used to show only "12/34" with no way to see who the 12 were.
 * This lists every student the assignment was given to, submitted first, with
 * their submission text, link or file name and marks where present.
 *
 * The file is fetched only when a teacher clicks it, never while listing —
 * it is a bytea blob, and a class of forty would be forty files in memory.
 *
 * Marks and feedback are saved per row rather than in one bulk submit. A
 * teacher marks one paper at a time, and a single Save covering thirty rows
 * turns one mistake into thirty.
 */

import { useEffect, useState } from "react";
import Modal from "@/components/ui/Modal";
import { fetchAssignmentStudents, openSubmissionFile, saveSubmissionReview } from "@/lib/api";
import SectionFilter from "@/components/ui/SectionFilter";

const fmt = (d) =>
  d ? new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";

const kb = (bytes) => (bytes ? `${Math.max(1, Math.round(bytes / 1024))} KB` : null);

export default function SubmissionsModal({ assignmentId, title, onClose }) {
  const [data, setData]       = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState("");
  const [tab, setTab]         = useState("submitted");
  const [section, setSection] = useState("");

  // Per-row editing state, keyed by student. Keyed rather than a single
  // "currently editing" slot so a teacher can type in several rows before
  // saving any of them, which is how marking actually goes.
  const [drafts, setDrafts]   = useState({});
  const [busyId, setBusyId]   = useState(null);   // file being opened
  const [savingId, setSavingId] = useState(null);
  const [savedId, setSavedId] = useState(null);
  const [rowError, setRowError] = useState({});

  useEffect(() => {
    if (!assignmentId) return;
    let alive = true;
    fetchAssignmentStudents(assignmentId)
      .then(d => { if (alive) { setData(d); setError(""); } })
      .catch(err => { if (alive) setError(err.message || "Could not load submissions."); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [assignmentId]);

  // The stored value until the teacher types; their text thereafter. Kept as
  // strings because an empty box must stay empty rather than becoming 0.
  const draftOf = (s) => drafts[s.student_id] ?? {
    marks:  s.marks_obtained != null ? String(s.marks_obtained) : "",
    remark: s.remark ?? "",
  };

  const setDraft = (studentId, patch) => {
    setDrafts((d) => ({ ...d, [studentId]: { ...(d[studentId] ?? {}), ...patch } }));
    setSavedId((id) => (id === studentId ? null : id));
    setRowError((e) => (e[studentId] ? { ...e, [studentId]: "" } : e));
  };

  const isDirty = (s) => {
    const d = drafts[s.student_id];
    if (!d) return false;
    const marks  = s.marks_obtained != null ? String(s.marks_obtained) : "";
    return (d.marks ?? marks) !== marks || (d.remark ?? (s.remark ?? "")) !== (s.remark ?? "");
  };

  const openFile = async (studentId, fileName) => {
    setBusyId(studentId);
    setRowError((e) => ({ ...e, [studentId]: "" }));
    try {
      await openSubmissionFile(assignmentId, studentId, fileName);
    } catch (err) {
      setRowError((e) => ({ ...e, [studentId]: err.message || "Could not open the file." }));
    } finally {
      setBusyId(null);
    }
  };

  const saveReview = async (s) => {
    const d = draftOf(s);
    setSavingId(s.student_id);
    setRowError((e) => ({ ...e, [s.student_id]: "" }));
    try {
      const updated = await saveSubmissionReview(assignmentId, s.student_id, {
        // An empty marks box means "leave it alone", not zero.
        marks_obtained: d.marks === "" ? null : Number(d.marks),
        remark: d.remark,
      });
      // Replace the row in place so the list shows what was stored, not what
      // was typed — if the server trimmed or rejected part of it, that shows.
      setData((prev) => prev && {
        ...prev,
        students: prev.students.map((row) =>
          // The review response carries no name, roll or section (they come
          // back null), so keep the row's own rather than blanking them.
          row.student_id === s.student_id
            ? { ...row, ...updated, full_name: row.full_name, roll_no: row.roll_no, section: row.section }
            : row),
      });
      setDrafts((all) => { const { [s.student_id]: _drop, ...rest } = all; return rest; });
      setSavedId(s.student_id);
    } catch (err) {
      setRowError((e) => ({ ...e, [s.student_id]: err.message || "Could not save." }));
    } finally {
      setSavingId(null);
    }
  };

  const everyone = data?.students ?? [];
  // Section chips only show for a teacher with more than one section here.
  const all = section
    ? everyone.filter(s => (s.section || "").trim() === section)
    : everyone;
  const submitted = all.filter(s => s.submitted_at);
  const pending   = all.filter(s => !s.submitted_at);
  const rows      = tab === "submitted" ? submitted : pending;

  const tabBtn = (key, label, count) => (
    <button
      type="button"
      onClick={() => setTab(key)}
      className="px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors"
      style={tab === key
        ? { background: "#EEF2FF", color: "#4F46E5" }
        : { background: "transparent", color: "#64748B" }}
    >
      {label} ({count})
    </button>
  );

  return (
    <Modal isOpen={!!assignmentId} onClose={onClose} title={title || "Submissions"} maxWidth="max-w-2xl">
      <div className="px-6 py-4">
        {loading ? (
          <div className="space-y-2">
            {[0, 1, 2].map(i => (
              <div key={i} className="h-12 rounded-xl animate-pulse" style={{ background: "#F1F5F9" }} />
            ))}
          </div>
        ) : error ? (
          <p className="text-sm py-8 text-center" style={{ color: "#DC2626" }}>{error}</p>
        ) : (
          <>
            <div className="mb-3">
              <SectionFilter students={everyone} value={section} onChange={setSection} />
            </div>
            <div className="flex items-center gap-1 mb-3">
              {tabBtn("submitted", "Submitted", submitted.length)}
              {tabBtn("pending", "Not submitted", pending.length)}
            </div>

            {rows.length === 0 ? (
              <p className="text-sm py-10 text-center" style={{ color: "#94A3B8" }}>
                {tab === "submitted" ? "No submissions yet." : "Everyone has submitted."}
              </p>
            ) : (
              <ul className="divide-y max-h-[55vh] overflow-y-auto" style={{ borderColor: "#F1F5F9" }}>
                {rows.map(s => (
                  <li key={s.student_id} className="py-3 flex gap-3">
                    <span
                      className="w-8 h-8 rounded-lg shrink-0 flex items-center justify-center text-[11px] font-bold"
                      style={{ background: "#F1F5F9", color: "#475569" }}
                    >
                      {s.roll_no || "—"}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2 flex-wrap">
                        <p className="text-sm font-semibold" style={{ color: "#0F172A" }}>{s.full_name}</p>
                        {s.submitted_at && (
                          <span className="text-[11px]" style={{ color: "#94A3B8" }}>{fmt(s.submitted_at)}</span>
                        )}
                      </div>

                      {s.submission_text && (
                        <p className="text-xs mt-1 whitespace-pre-wrap" style={{ color: "#475569" }}>
                          {s.submission_text}
                        </p>
                      )}

                      <div className="flex items-center gap-3 mt-1 flex-wrap">
                        {s.submitted_file_name && (
                          // A button, not a link: the endpoint needs the
                          // Authorization header, which an anchor cannot send.
                          <button
                            type="button"
                            onClick={() => openFile(s.student_id, s.submitted_file_name)}
                            disabled={busyId === s.student_id}
                            className="text-xs underline"
                            style={{ color: "#6366F1", background: "none", border: 0, padding: 0, cursor: "pointer" }}
                          >
                            📎 {s.submitted_file_name}{kb(s.submitted_file_size) ? ` · ${kb(s.submitted_file_size)}` : ""}
                            {busyId === s.student_id ? " · opening…" : ""}
                          </button>
                        )}
                        {s.submission_link && (
                          <a
                            href={s.submission_link}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs underline"
                            style={{ color: "#6366F1" }}
                          >
                            Open link
                          </a>
                        )}
                        {s.marks_obtained != null && (
                          <span className="text-xs font-semibold" style={{ color: "#10B981" }}>
                            {s.marks_obtained}{s.total_marks != null ? ` / ${s.total_marks}` : ""}
                          </span>
                        )}
                        {s.submitted_at && !s.submission_text && !s.submitted_file_name && !s.submission_link && (
                          <span className="text-xs" style={{ color: "#94A3B8" }}>Marked submitted, no content attached</span>
                        )}
                      </div>

                      {/*
                        Marking is offered only once something has been turned
                        in. A row with no submission is a student who has not
                        done the work, and a marks box against it invites a
                        grade for something nobody has read.
                      */}
                      {s.submitted_at && (
                        <div className="flex items-end gap-2 mt-2 flex-wrap">
                          <label className="text-[11px]" style={{ color: "#64748B" }}>
                            Marks
                            <input
                              type="number"
                              min={0}
                              max={s.total_marks ?? undefined}
                              step="0.5"
                              value={draftOf(s).marks}
                              onChange={(e) => setDraft(s.student_id, { marks: e.target.value })}
                              className="block text-xs mt-0.5"
                              style={{ width: 72, padding: "5px 7px", border: "1px solid #E2E8F0", borderRadius: 7 }}
                            />
                          </label>
                          {s.total_marks != null && (
                            <span className="text-[11px] pb-2" style={{ color: "#94A3B8" }}>/ {s.total_marks}</span>
                          )}
                          <label className="text-[11px] flex-1" style={{ color: "#64748B", minWidth: 180 }}>
                            Feedback
                            <input
                              type="text"
                              value={draftOf(s).remark}
                              onChange={(e) => setDraft(s.student_id, { remark: e.target.value })}
                              placeholder="Optional note for the student"
                              className="block text-xs mt-0.5 w-full"
                              style={{ padding: "5px 7px", border: "1px solid #E2E8F0", borderRadius: 7 }}
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() => saveReview(s)}
                            disabled={savingId === s.student_id || !isDirty(s)}
                            className="text-xs font-semibold"
                            style={{
                              padding: "6px 12px", borderRadius: 7, border: 0, color: "#fff",
                              background: isDirty(s) ? "#6366F1" : "#CBD5E1",
                              cursor: isDirty(s) ? "pointer" : "default",
                            }}
                          >
                            {savingId === s.student_id ? "Saving…" : savedId === s.student_id ? "Saved" : "Save"}
                          </button>
                        </div>
                      )}
                      {rowError[s.student_id] && (
                        <p className="text-[11px] mt-1" style={{ color: "#DC2626" }}>{rowError[s.student_id]}</p>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
