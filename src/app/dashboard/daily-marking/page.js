"use client";

/**
 * Daily Marking — what was actually taught today, one tap per period.
 *
 * This is the screen the whole syllabus planner rests on. Coverage, the
 * headmaster's dashboard and the scoping of auto test are all derived from
 * what gets saved here, and nothing else in the feature produces data.
 *
 * So the bar is thirty seconds for a full day. The periods come pre-filled
 * from the timetable with the topic the plan says is next, and the teacher
 * taps a status against each one. Nothing to type unless she wants to add a
 * remark.
 *
 * Deliberately not sending X-Class-Id: a teacher has periods in several
 * classes on the same day, so the class travels on each row. See plannerApi.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import DateField from "@/components/ui/DateField";
import { fetchCurrentLesson, fetchToday, requestCorrection, saveDay } from "@/lib/plannerApi";
import { fetchClasses, fetchLessonPlanItems, logLessonPlanItems } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";

const STATUSES = [
  { key: "taught",    label: "Completed",     bg: "#ECFDF5", color: "#059669", border: "#A7F3D0" },
  { key: "partly",    label: "In progress",     bg: "#FFFBEB", color: "#D97706", border: "#FDE68A" },
  { key: "not_taken", label: "Not taken",  bg: "#FEF2F2", color: "#DC2626", border: "#FECACA" },
];

// Why a period was not taken. Required, so "Not taken" is never a silent skip.
const NOT_TAKEN_REASONS = ["Leave", "Exam duty", "Event", "Other"];
// The reason travels in remarks as "Reason: detail"; split it back on load.
const splitReason = (text) => {
  const r = NOT_TAKEN_REASONS.find((x) => text === x || (text || "").startsWith(`${x}: `));
  return r ? { reason: r, detail: text.slice(r.length + 2) } : { reason: "", detail: text || "" };
};
const shortDate = (iso) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

const todayISO = () => new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD, local

const timeShort = (iso) =>
  new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

const pretty = (iso) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", {
    weekday: "long", day: "numeric", month: "short",
  });

export default function DailyMarkingPage() {
  const { user } = useAuth();
  const [date, setDate]         = useState(todayISO);
  const [day, setDay]           = useState(null);
  const [marks, setMarks]       = useState({});   // period_no -> status
  const [remarks, setRemarks]   = useState({});   // period_no -> text
  const [reasons, setReasons]   = useState({});   // period_no -> Not taken reason
  const [openRemark, setOpenRemark] = useState(null); // period with the optional note open
  const [noPlanWarn, setNoPlanWarn] = useState({});   // period_no -> clicked a status with no lesson plan
  const [classNames, setClassNames] = useState({});
  const [isLoading, setIsLoading]   = useState(true);
  const [isSaving, setIsSaving]     = useState(false);
  const [error, setError]           = useState("");
  const [saved, setSaved]           = useState("");

  /* Correction requests. A period saved on an earlier day comes back with
     locked: true and cannot be changed here; the teacher asks the
     headmaster, and an approval opens it for 24 hours. */
  const [asking, setAsking]         = useState(null);  // the item being asked about
  const [reason, setReason]         = useState("");
  const [isAsking, setIsAsking]     = useState(false);
  const [askError, setAskError]     = useState("");

  /* The sub-topic and activity checklist, per period.
     checklists: period_no -> { subtopics, activities, completion_percent }
     ticked:     period_no -> Set of item_id

     Loaded only for periods the teacher has actually marked. A class with no
     lesson plan has no items, and the section simply does not appear — the
     checklist is an addition to marking, never a precondition for it. */
  const [checklists, setChecklists] = useState({});
  const [ticked, setTicked]         = useState({});

  // Class names with their section, from the faculty backend.
  //
  // The planner now sends class_name and subject_name of its own, resolved
  // from class_master and subject_master — so this is no longer the only
  // source. It is kept because it carries the section too ("7th Grade A"),
  // and the planner's name does not. Where a teacher is not in
  // teacher_class_subject_map for a class they have timetable rows in, this
  // list has no entry and the planner's name is what shows.
  useEffect(() => {
    fetchClasses()
      .then((d) => {
        const map = {};
        (d?.classes || d?.items || []).forEach((c) => {
          map[c.class_id] = [c.class_name, c.section_name].filter(Boolean).join(" ");
        });
        setClassNames(map);
      })
      .catch(() => setClassNames({}));
  }, []);

  /**
   * Attach the topic each period should be covering.
   *
   * A period that comes from the timetable arrives with plan_id and topic_name
   * null — the planner's prefill does not look up the plan. Saving it that way
   * writes a teaching_log row with no plan_id, and coverage counts periods per
   * plan row, so the whole day would mark as done and coverage would stay at
   * zero. One call per class and subject fills it in.
   */
  const withTopics = useCallback(async (data) => {
    const rows = data?.items ?? [];
    const pairs = [
      ...new Set(
        // Only unmarked periods. A saved period with no plan_id must keep it;
        // giving it the plan's next topic would credit that topic on re-save.
        rows.filter((r) => !r.plan_id && !r.status && r.subject_id).map((r) => `${r.class_id}|${r.subject_id}`)
      ),
    ];
    if (pairs.length === 0) return data;

    const current = {};
    await Promise.all(
      pairs.map(async (key) => {
        const [classId, subjectId] = key.split("|").map(Number);
        try {
          current[key] = await fetchCurrentLesson(classId, subjectId);
        } catch {
          // No plan for that class and subject yet. The period still shows,
          // flagged as not in the plan, so she can record what she taught.
          current[key] = null;
        }
      })
    );

    return {
      ...data,
      items: rows.map((row) => {
        if (row.plan_id || row.status) return row;
        const hit = current[`${row.class_id}|${row.subject_id}`];
        return hit ? { ...row, plan_id: hit.plan_id, topic_name: hit.topic_name } : row;
      }),
    };
  }, []);

  /* Only the latest load may fill the screen. Clicking ← twice quickly
     started two loads; whichever answered last won, so the page could say
     14 Dec while showing 15 Dec's periods — and Save then wrote those
     periods under the wrong date. */
  const loadSeq = useRef(0);
  const requested = useRef(new Set()); // date:period checklists already asked for

  const load = useCallback(async (forDate) => {
    const seq = ++loadSeq.current;
    setIsLoading(true);
    setError("");
    setSaved("");
    try {
      const data = await withTopics(await fetchToday(forDate));
      if (seq !== loadSeq.current) return;
      setDay(data);
      // Pre-tick whatever is already saved, so a second visit shows the day
      // as it stands rather than blank.
      const existing = {};
      const existingRemarks = {};
      const existingReasons = {};
      (data?.items || []).forEach((item) => {
        if (item.status) existing[item.period_no] = item.status;
        if (item.status === "not_taken") {
          const { reason, detail } = splitReason(item.remarks || "");
          if (reason) existingReasons[item.period_no] = reason;
          if (detail) existingRemarks[item.period_no] = detail;
        } else if (item.remarks) existingRemarks[item.period_no] = item.remarks;
      });
      setMarks(existing);
      setRemarks(existingRemarks);
      setReasons(existingReasons);
    } catch (err) {
      if (seq !== loadSeq.current) return;
      setDay(null);
      setError(err.message || "Could not load today's periods.");
    } finally {
      if (seq === loadSeq.current) setIsLoading(false);
    }
  }, [withTopics]);

  useEffect(() => {
    // Checklists and ticks are keyed by period number, so another day's
    // would show against this day's periods. Start clean for each date.
    setChecklists({});
    setTicked({});
    setNoPlanWarn({});
    load(date);
  }, [date, load]);

  const items = day?.items ?? [];
  const isPastDay = date < todayISO();
  const hasLocked = items.some((i) => i.locked);
  const markedCount = useMemo(
    () => items.filter((i) => marks[i.period_no]).length,
    [items, marks]
  );
  const allMarked = items.length > 0 && markedCount === items.length;
  // What Save will actually send: locked periods are left out.
  const saveCount = items.filter((i) => marks[i.period_no] && !i.locked).length;

  /* Load a period's checklist up front.

     Whether a period has a checklist decides how it is marked: with one, the
     ticks set the status; without one, the teacher picks Taught or Partly. */
  const loadChecklist = useCallback(async (item) => {
    if (!item?.class_id || !item?.subject_id) return;
    const key = `${day?.log_date || date}:${item.period_no}`;
    if (checklists[item.period_no] || requested.current.has(key)) return;
    requested.current.add(key);
    /* Every sub-topic for the subject, not only the one the plan pinned to
       this period.

       Asking for one period's items was wrong twice over. A teacher marking
       "partly" wants to say *which parts of the topic* they covered, and the
       plan's period numbering is a suggestion, not the order a class
       actually moves at. It also made the badge lie: the live figure counted
       the filtered list — one of one, 100% — while the server counted all
       of them, so the number collapsed the moment it was saved. */
    let data;
    try {
      data = await fetchLessonPlanItems({
      classId: item.class_id,
      subjectId: item.subject_id,
      // This chapter's sub-topics only, so ticking all of them means the
      // chapter is taught — not every sub-topic in the subject.
      planId: item.plan_id ?? undefined,
      logDate: day?.log_date || date,
      logPeriod: item.period_no,
      });
    } catch {
      requested.current.delete(key); // allow a retry on the next render
      setChecklists((prev) => ({ ...prev, [item.period_no]: { failed: true, subtopics: [], activities: [], extras: [] } }));
      return;
    }
    setChecklists((prev) => ({ ...prev, [item.period_no]: data }));
    // Pre-tick what this period already recorded. Ticks from other periods
    // show as done (greyed) and are not saved again here.
    setTicked((prev) => ({
      ...prev,
      [item.period_no]: prev[item.period_no]
        ?? new Set([...data.subtopics, ...data.activities, ...(data.extras ?? [])]
             .filter((i) => i.done_here).map((i) => i.item_id)),
    }));
  }, [checklists, day, date]);

  useEffect(() => {
    (day?.items ?? []).forEach((i) => { if (i.plan_id) loadChecklist(i); });
  }, [day, loadChecklist]);

  // A checklist that can decide the status: sub-topics or extra periods.
  const hasList = (periodNo) => {
    const l = checklists[periodNo];
    return !!l && (l.subtopics.length > 0 || (l.extras ?? []).length > 0);
  };

  /* Where the chapter stands with this period's ticks: done counts sub-topics
     ticked here or in an earlier period. */
  const progress = (periodNo, set = ticked[periodNo] ?? new Set()) => {
    const l = checklists[periodNo];
    const subs = l?.subtopics ?? [];
    const here = subs.filter((s) => set.has(s.item_id)).length;
    const done = subs.filter((s) => set.has(s.item_id) || s.done_on).length;
    const allExtras = l?.extras ?? [];
    const extras = allExtras.filter((x) => set.has(x.item_id));
    const extrasDone = allExtras.filter((x) => set.has(x.item_id) || x.done_on).length;
    // Completed needs every sub-topic and every planned extra period done.
    const complete = subs.length + allExtras.length > 0 &&
      done === subs.length && extrasDone === allExtras.length;
    return { here, done, total: subs.length, extras, extrasDone, extrasTotal: allExtras.length, complete };
  };

  const setStatus = (periodNo, status) => {
    const item = items.find((i) => i.period_no === periodNo);
    // Completed / In progress need a lesson plan (its sub-topics are the proof).
    if (status !== "not_taken" && !hasList(periodNo) && (!item?.plan_id || checklists[periodNo])) {
      // A second click closes the message again.
      setNoPlanWarn((p) => ({ ...p, [periodNo]: !p[periodNo] }));
      return;
    }
    setNoPlanWarn((p) => ({ ...p, [periodNo]: false }));
    setSaved("");
    const next = marks[periodNo] === status ? undefined : status;
    setMarks((prev) => ({ ...prev, [periodNo]: next }));
  };

  /* With a checklist the ticks pick the status: everything in the chapter
     done (sub-topics and extra periods) is Completed, anything less is In
     progress. Nothing ticked leaves the period unmarked. */
  const statusFromTicks = (periodNo, set) => {
    const { here, extras, complete } = progress(periodNo, set);
    if (here === 0 && extras.length === 0) return undefined;
    return complete ? "taught" : "partly";
  };

  /* With a checklist, Completed is open only once the chapter's sub-topics
     and extra periods are all ticked, and In progress once something is
     ticked in this period. Not taken is always open. */
  const canPick = (periodNo, key) => {
    if (key === "not_taken") return true;
    // No lesson plan: the buttons look normal and the click explains why
    // (setStatus), rather than a warning on every period up front.
    if (!hasList(periodNo)) return true;
    const pr = progress(periodNo);
    if (key === "taught") return pr.complete && (pr.here > 0 || pr.extras.length > 0);
    return pr.here > 0 || pr.extras.length > 0;
  };

  const toggleItem = (periodNo, itemId) => {
    setSaved("");
    const set = new Set(ticked[periodNo] ?? []);
    set.has(itemId) ? set.delete(itemId) : set.add(itemId);
    setTicked((prev) => ({ ...prev, [periodNo]: set }));
    if (hasList(periodNo) && marks[periodNo] !== "not_taken") {
      setMarks((prev) => ({ ...prev, [periodNo]: statusFromTicks(periodNo, set) }));
    }
  };

  /* The percentage as it will be once this is saved.

     The server's number counts what is already recorded; this adds the ticks
     the teacher has just made and removes those they have cleared, so the
     figure on screen matches what they are about to save rather than what
     was true when the page loaded. The server's response is authoritative
     and replaces it on save. */
  const livePercent = (periodNo) => {
    const list = checklists[periodNo];
    if (!list || list.subtopics.length === 0) return null;
    const { done, total } = progress(periodNo);
    return Math.round((done / total) * 100);
  };

  const onSave = async () => {
    const noReason = items.find((i) => !i.locked && marks[i.period_no] === "not_taken" &&
      (!reasons[i.period_no] || (reasons[i.period_no] === "Other" && !(remarks[i.period_no] || "").trim())));
    const noExtraNote = items.find((i) => !i.locked && hasList(i.period_no) &&
      marks[i.period_no] && marks[i.period_no] !== "not_taken" &&
      progress(i.period_no).extras.length > 0 && !(remarks[i.period_no] || "").trim());
    if (noExtraNote) {
      setError(`${noExtraNote.period_label || `Period ${noExtraNote.period_no}`}: enter why you took this extra period and what you did.`);
      return;
    }
    if (noReason) {
      setError(`${noReason.period_label || `Period ${noReason.period_no}`}: choose why it was not taken` +
        (reasons[noReason.period_no] === "Other" ? " and write a line." : "."));
      return;
    }
    // A locked period is never sent: the planner would refuse the whole day.
    const entries = items
      .filter((i) => marks[i.period_no] && !i.locked)
      .map((i) => ({
        period_no:  i.period_no,
        class_id:   i.class_id,
        subject_id: i.subject_id,
        plan_id:    i.plan_id ?? null,
        status:     marks[i.period_no],
        remarks:    marks[i.period_no] === "not_taken"
          ? [reasons[i.period_no], (remarks[i.period_no] || "").trim()].filter(Boolean).join(": ")
          : (remarks[i.period_no] || "").trim() || null,
      }));

    if (entries.length === 0) {
      setError(hasLocked
        ? "Nothing to save. The marked periods on this day are locked; use Request correction to change one."
        : "Nothing marked yet. Tap a status against at least one period.");
      return;
    }

    setIsSaving(true);
    setError("");
    try {
      /* The planner first, always.

         Status is what the headmaster's coverage is computed from, and it
         lives in a different service from the checklist. Saving it first
         means a failure writing the checklist leaves the mark standing —
         the teacher's register is correct and only the detail is missing.
         The other order would lose the mark over an optional extra. */
      // The date the periods were loaded for, not whatever the picker says now.
      const forDate = day?.log_date || date;
      if (forDate !== date) {
        setError("The page is still loading that day. Please wait a moment and save again.");
        return;
      }
      const data = await withTopics(await saveDay(forDate, entries));
      setDay(data);

      /* Then the checklist, one call per marked period that has one.
         Failures here are reported but do not undo the marking above. */
      const failures = [];
      for (const entry of entries) {
        const list = checklists[entry.period_no];
        if (!list || (list.subtopics.length === 0 && list.activities.length === 0 &&
                      (list.extras ?? []).length === 0)) continue;
        try {
          const res = await logLessonPlanItems({
            logDate: date,
            periodNo: entry.period_no,
            classId: entry.class_id,
            subjectId: entry.subject_id,
            // A period not taken covered nothing; its ticks stay on screen only.
            itemIds: entry.status === "not_taken" ? [] : [...(ticked[entry.period_no] ?? [])],
          });
          // The server's percentage is the real one — it counts every date,
          // not just this screen's ticks.
          setChecklists((prev) => ({
            ...prev,
            [entry.period_no]: { ...prev[entry.period_no], completion_percent: res.completion_percent },
          }));
        } catch {
          failures.push(entry.period_no);
        }
      }

      setSaved(`Saved ${entries.length} period${entries.length === 1 ? "" : "s"}.`);
      if (failures.length) {
        setError(
          `Marking saved. The sub-topics for period ${failures.join(", ")} could not be saved — try again.`
        );
      }
    } catch (err) {
      setError(err.message || "Could not save. Please try again.");
    } finally {
      setIsSaving(false);
    }
  };

  const openAsk = (item) => {
    setAsking(item);
    setReason("");
    setAskError("");
  };

  const sendAsk = async () => {
    if (reason.trim().length < 5) {
      setAskError("Please say what needs to change (at least 5 characters).");
      return;
    }
    setIsAsking(true);
    setAskError("");
    try {
      await requestCorrection({
        classId: asking.class_id,
        logDate: date,
        periodNo: asking.period_no,
        reason: reason.trim(),
      });
      setAsking(null);
      await load(date);
      setSaved("Request sent to the headmaster. You can edit this period once it is approved.");
    } catch (err) {
      setAskError(err.message || "Could not send the request. Please try again.");
    } finally {
      setIsAsking(false);
    }
  };

  const shiftDate = (days) => {
    const d = new Date(`${date}T00:00:00`);
    d.setDate(d.getDate() + days);
    setDate(d.toLocaleDateString("en-CA"));
  };

  return (
    <div className="max-w-4xl mx-auto space-y-5 animate-fade-in">

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 mb-0.5">
            <div className="w-8 h-8 rounded-lg ai-gradient flex items-center justify-center">
              <svg className="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            </div>
            <h1 className="text-2xl font-bold" style={{ color: "#F1F5F9", fontFamily: "var(--font-space-grotesk)" }}>
              Daily Marking
            </h1>
          </div>
          <p className="text-sm pl-10" style={{ color: "#94A3B8" }}>
            {user?.name ? `${user.name} · ` : ""}{pretty(date)}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button onClick={() => shiftDate(-1)} aria-label="Previous day"
            className="px-2.5 py-2 rounded-lg text-sm cursor-pointer"
            style={{ border: "1px solid #E2E8F0", background: "white", color: "#475569" }}>←</button>
          <DateField value={date} max={todayISO()} onChange={setDate}
            aria-label="Date" className="shrink-0" clearable={false}
            style={{ width: 160, borderRadius: 8, height: 38 }} />
          <button onClick={() => shiftDate(1)} aria-label="Next day"
            disabled={date >= todayISO()}
            className="px-2.5 py-2 rounded-lg text-sm"
            style={{
              border: "1px solid #E2E8F0", background: "white",
              color: date >= todayISO() ? "#CBD5E1" : "#475569",
              cursor: date >= todayISO() ? "not-allowed" : "pointer",
            }}>→</button>
        </div>
      </div>

      {/* Progress + mark-all */}
      {!isLoading && day?.is_working_day && items.length > 0 && (
        <div className="bg-white rounded-2xl p-4 flex items-center gap-4"
          style={{ border: "1px solid rgba(99,102,241,0.1)" }}>
          <div className="flex-1">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-semibold" style={{ color: "#475569" }}>
                {markedCount} of {items.length} periods marked
              </span>
              {allMarked && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full"
                  style={{ background: "#ECFDF5", color: "#10B981" }}>Day complete</span>
              )}
            </div>
            <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "#EEF2FF" }}>
              <div className="h-full rounded-full transition-all duration-500"
                style={{
                  width: `${items.length ? (markedCount / items.length) * 100 : 0}%`,
                  background: allMarked ? "#10B981" : "linear-gradient(90deg,#6366F1,#8B5CF6)",
                }} />
            </div>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-xl px-4 py-3 text-sm"
          style={{ background: "#FEF2F2", color: "#B91C1C", border: "1px solid #FECACA" }}>
          {error}
        </div>
      )}
      {saved && (
        <div className="rounded-xl px-4 py-3 text-sm"
          style={{ background: "#ECFDF5", color: "#047857", border: "1px solid #A7F3D0" }}>
          {saved}
        </div>
      )}

      {!isLoading && isPastDay && hasLocked && (
        <div className="rounded-xl px-4 py-3 text-xs"
          style={{ background: "#F8FAFC", color: "#475569", border: "1px solid #E2E8F0" }}>
          🔒 Periods saved on an earlier day are locked. To change one, use <strong>Request correction</strong>;
          once the headmaster approves, that period opens for 24 hours.
        </div>
      )}

      {/* Periods */}
      {isLoading ? (
        <div className="space-y-3">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 rounded-2xl bg-white animate-pulse"
              style={{ border: "1px solid rgba(99,102,241,0.1)" }} />
          ))}
        </div>
      ) : !day?.is_working_day ? (
        <div className="text-center py-16 bg-white rounded-2xl" style={{ border: "1px solid rgba(99,102,241,0.1)" }}>
          <p className="text-sm font-medium" style={{ color: "#64748B" }}>School is closed on this day.</p>
          <p className="text-xs mt-1" style={{ color: "#94A3B8" }}>Sunday or a holiday — nothing to mark.</p>
        </div>
      ) : items.length === 0 ? (
        <div className="text-center py-16 bg-white rounded-2xl" style={{ border: "1px solid rgba(99,102,241,0.1)" }}>
          <p className="text-sm font-medium" style={{ color: "#64748B" }}>No periods scheduled for you today.</p>
          <p className="text-xs mt-1" style={{ color: "#94A3B8" }}>
            If that looks wrong, your timetable may not be set up yet.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item) => {
            const chosen = marks[item.period_no];
            /* The planner's own class_name first.

               This used to rely only on classNames, built from the faculty
               API's class list — which is the teacher's *assigned* classes,
               from teacher_class_subject_map. A teacher with timetable rows
               for a class they are not mapped to is missing from that map, so
               the lookup failed and the raw id showed as "Class 32".

               The planner now sends the name resolved from class_master, so
               it covers that gap. classNames stays as the fallback because it
               includes the section ("7th Grade A"), which the planner's name
               does not. */
            const className =
              classNames[item.class_id] || item.class_name || `Class ${item.class_id}`;
            const locked = !!item.locked;
            return (
              <div key={item.period_no} className="bg-white rounded-2xl p-4"
                style={{ border: `1px solid ${chosen ? "rgba(16,185,129,0.25)" : "rgba(99,102,241,0.1)"}` }}>

                <div className="flex items-start gap-3 mb-3">
                  {/* The school's name for the slot ("7th Period"). period_no
                      counts assembly and breaks, so P11 meant nothing. */}
                  <span className="min-w-9 h-9 px-2 rounded-xl flex items-center justify-center shrink-0 text-xs font-bold whitespace-nowrap"
                    style={{ background: "#EEF2FF", color: "#6366F1" }}>
                    {item.period_label || `P${item.period_no}`}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold truncate" style={{ color: "#0F172A" }}>
                      {item.topic_name || "No topic planned"}
                    </p>
                    <p className="text-xs mt-0.5 truncate" style={{ color: "#94A3B8" }}>
                      {className}
                      {!item.plan_id && (
                        <span className="ml-2" style={{ color: "#D97706" }}>· not in the plan</span>
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {STATUSES.map((s) => {
                    const on = chosen === s.key;
                    const blocked = !on && !canPick(item.period_no, s.key);
                    const off = locked || blocked;
                    return (
                      <button key={s.key} onClick={() => setStatus(item.period_no, s.key)}
                        disabled={off}
                        title={blocked ? (s.key === "taught"
                          ? "Tick all sub-topics and extra periods of this chapter to complete it"
                          : "Tick what you covered in this period first") : undefined}
                        className="px-3 py-2 rounded-lg text-xs font-semibold transition-all"
                        style={{
                          background: on ? s.bg : "white",
                          color: on ? s.color : "#64748B",
                          border: `1px solid ${on ? s.border : "#E2E8F0"}`,
                          cursor: off ? "not-allowed" : "pointer",
                          opacity: off && !on ? 0.45 : 1,
                        }}>
                        {s.label}
                      </button>
                    );
                  })}
                  {!locked && marks[item.period_no] && marks[item.period_no] !== "not_taken" &&
                   !(hasList(item.period_no) && progress(item.period_no).extras.length > 0) && (
                    <button
                      onClick={() => setOpenRemark(openRemark === item.period_no ? null : item.period_no)}
                      className="ml-auto text-xs font-medium cursor-pointer px-2 py-2 rounded-lg"
                      style={{ color: remarks[item.period_no] ? "#6366F1" : "#94A3B8" }}>
                      {remarks[item.period_no] ? "Edit note" : "Add note"}
                    </button>
                  )}
                  {locked && item.correction_status === "pending" && (
                    <span className="ml-auto text-[11px] font-semibold px-2.5 py-1.5 rounded-lg"
                      style={{ background: "#FFFBEB", color: "#B45309", border: "1px solid #FDE68A" }}>
                      ⏳ Correction requested — waiting for the headmaster
                    </span>
                  )}
                  {locked && item.correction_status !== "pending" && (
                    <button onClick={() => openAsk(item)}
                      className="ml-auto text-xs font-semibold cursor-pointer px-3 py-2 rounded-lg"
                      style={{ color: "#6366F1", background: "#EEF2FF" }}>
                      🔒 Request correction
                    </button>
                  )}
                </div>

                {!locked && noPlanWarn[item.period_no] && marks[item.period_no] !== "not_taken" &&
                 !hasList(item.period_no) && (() => {
                  const failed = checklists[item.period_no]?.failed;
                  return (
                    <div className="mt-3 px-3 py-2.5 rounded-xl flex flex-wrap items-center gap-2 text-xs"
                      style={{ background: "#FFFBEB", border: "1px solid #FDE68A", color: "#92400E" }}>
                      <span className="flex-1 min-w-[200px]">
                        {failed
                          ? "Could not load this chapter's lesson plan. Reload the page to try again."
                          : !item.plan_id
                            ? "⚠ No chapter is planned for this period, so it can't be marked Completed or In progress. Ask your coordinator to add it to the syllabus plan."
                            : <>⚠ No lesson plan generated for <strong>{item.topic_name || "this chapter"}</strong>. Generate it in Lesson Planner, then tick what you covered here.</>}
                      </span>
                      {item.plan_id && !failed && (
                        <a href="/dashboard/lesson-planner" className="font-semibold px-2.5 py-1 rounded-lg"
                          style={{ background: "#FEF3C7", color: "#92400E" }}>Go to Lesson Planner →</a>
                      )}
                    </div>
                  );
                })()}
                {locked && item.correction_status === "rejected" && (
                  <p className="text-[11px] mt-2" style={{ color: "#B91C1C" }}>
                    Your last request for this period was not approved. You can ask again with more detail.
                  </p>
                )}
                {!locked && item.unlocked_until && (
                  <p className="text-[11px] mt-2 font-medium" style={{ color: "#047857" }}>
                    ✓ Correction approved — you can change this period until {timeShort(item.unlocked_until)}.
                  </p>
                )}

                {(() => {
                  /* Every marked period carries a line for the headmaster.
                     Not taken needs a reason; Other needs the line too. */
                  const st = marks[item.period_no];
                  if (!st) return null;
                  const nt = st === "not_taken";
                  const extra = !nt && hasList(item.period_no) && progress(item.period_no).extras.length > 0;
                  const hasNote = !!(remarks[item.period_no] || "").trim();
                  // Normal periods: the ticks say enough; the note is optional and closed.
                  if (!nt && !extra && openRemark !== item.period_no && !hasNote) return null;
                  const needLine = (nt && reasons[item.period_no] === "Other") || extra;
                  return (
                    <div className="mt-3">
                      {nt && (
                        <>
                          <label className="block text-xs font-semibold mb-1.5" style={{ color: "#475569" }}>
                            Why was it not taken? <span style={{ color: "#DC2626" }}>*</span>
                          </label>
                          <div className="flex flex-wrap gap-1.5 mb-2">
                            {NOT_TAKEN_REASONS.map((r) => {
                              const on = reasons[item.period_no] === r;
                              return (
                                <button key={r} type="button" disabled={locked}
                                  onClick={() => { setSaved(""); setReasons((p) => ({ ...p, [item.period_no]: r })); }}
                                  className="px-2.5 py-1 rounded-lg text-[12px] font-medium"
                                  style={{
                                    background: on ? "#FEF2F2" : "#F8FAFC",
                                    border: `1px solid ${on ? "#FECACA" : "#E2E8F0"}`,
                                    color: on ? "#DC2626" : "#64748B",
                                    cursor: locked ? "not-allowed" : "pointer",
                                  }}>
                                  {r}
                                </button>
                              );
                            })}
                          </div>
                        </>
                      )}
                      {extra && (
                        <label className="block text-xs font-semibold mb-1.5" style={{ color: "#475569" }}>
                          Why did you take this extra period, and what did you do? <span style={{ color: "#DC2626" }}>*</span>
                        </label>
                      )}
                      <textarea
                        value={remarks[item.period_no] || ""}
                        onChange={(e) => { setSaved(""); setRemarks((p) => ({ ...p, [item.period_no]: e.target.value })); }}
                        placeholder={nt ? (needLine ? "Say what happened (required)" : "Details — optional")
                          : extra ? "e.g. Workbook exercises 1–5, students were behind on map work"
                          : "Optional note for the headmaster"}
                        maxLength={280}
                        rows={2}
                        disabled={locked}
                        className="w-full px-3 py-2 text-sm rounded-xl focus:outline-none resize-none"
                        style={{ border: `1.5px solid ${needLine && !remarks[item.period_no] ? "#FCA5A5" : "#E2E8F0"}`, color: "#0F172A" }}
                      />
                      <p className="text-[10px] text-right mt-0.5" style={{ color: "#94A3B8" }}>
                        {(remarks[item.period_no] || "").length}/280
                      </p>
                    </div>
                  );
                })()}

                {/* What was covered.

                    Shown only once the period is marked taught or partly, and
                    only when the lesson plan actually produced a checklist.
                    A class with no plan sees nothing extra and marks exactly
                    as it did before. */}
                {(hasList(item.period_no)
                    ? marks[item.period_no] !== "not_taken"
                    : marks[item.period_no] === "taught" || marks[item.period_no] === "partly") &&
                 checklists[item.period_no] &&
                 (checklists[item.period_no].subtopics.length > 0 ||
                  checklists[item.period_no].activities.length > 0 ||
                  (checklists[item.period_no].extras ?? []).length > 0) && (
                  <div className="mt-3 pt-3" style={{ borderTop: "1px dashed #E2E8F0" }}>

                    {checklists[item.period_no].subtopics.length > 0 && (
                      <>
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-[11px] font-bold uppercase tracking-wider"
                            style={{ color: "#6366F1" }}>Sub-topics covered</span>
                          {livePercent(item.period_no) !== null && (
                            <span className="text-[11px] font-bold px-2 py-0.5 rounded-lg"
                              style={{ background: "#EEF2FF", color: "#4338CA" }}>
                              {livePercent(item.period_no)}% of {item.plan_id ? "chapter" : "syllabus"}
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] mb-2" style={{ color: "#94A3B8" }}>
                          Tick what you covered in this period. Ticking the last remaining sub-topic completes the chapter.
                        </p>
                        <div className="space-y-1.5 mb-3">
                          {checklists[item.period_no].subtopics.map((s) => {
                            const on = (ticked[item.period_no] ?? new Set()).has(s.item_id);
                            // Done in an earlier period: shown, not ticked again.
                            const earlier = !on && !!s.done_on;
                            return (
                              <label key={s.item_id} className={`flex items-start gap-2.5 ${earlier || locked ? "" : "cursor-pointer"}`}>
                                <input type="checkbox" checked={on || earlier} disabled={earlier || locked}
                                  onChange={() => toggleItem(item.period_no, s.item_id)}
                                  className="mt-0.5 shrink-0" style={{ accentColor: earlier ? "#94A3B8" : "#6366F1" }} />
                                <span className="text-[13px] leading-snug"
                                  style={{ color: earlier ? "#94A3B8" : on ? "#0F172A" : "#475569" }}>
                                  {s.item_text}
                                  {earlier && <span className="ml-1.5 text-[11px] font-medium">· done {shortDate(s.done_on)}</span>}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      </>
                    )}

                    {checklists[item.period_no].activities.length > 0 && (
                      <>
                        <span className="text-[11px] font-bold uppercase tracking-wider block mb-1.5"
                          style={{ color: "#8B5CF6" }}>Activity performed</span>
                        {/* Checkboxes rather than a single-select: a period can
                            run more than one activity, and a teacher who ran
                            none should be able to leave them all clear. */}
                        <div className="flex flex-wrap gap-1.5">
                          {checklists[item.period_no].activities.map((a) => {
                            const on = (ticked[item.period_no] ?? new Set()).has(a.item_id);
                            return (
                              <button key={a.item_id} type="button"
                                onClick={() => toggleItem(item.period_no, a.item_id)}
                                className="px-2.5 py-1 rounded-lg text-[12px] text-left"
                                style={{
                                  background: on ? "#F5F3FF" : "#F8FAFC",
                                  border: `1px solid ${on ? "#DDD6FE" : "#E2E8F0"}`,
                                  color: on ? "#6D28D9" : "#64748B",
                                }}>
                                {on ? "✓ " : ""}{a.item_text}
                              </button>
                            );
                          })}
                        </div>
                      </>
                    )}

                    {/* Extra periods planned in the Lesson Planner (workbook,
                        review…). Ticking one with no sub-topic records the
                        period as an extra period. */}
                    {(checklists[item.period_no].extras ?? []).length > 0 && (
                      <>
                        <span className="text-[11px] font-bold uppercase tracking-wider block mt-3 mb-1.5"
                          style={{ color: "#0F766E" }}>Extra periods done</span>
                        <div className="flex flex-wrap gap-1.5">
                          {checklists[item.period_no].extras.map((x) => {
                            const on = (ticked[item.period_no] ?? new Set()).has(x.item_id);
                            const earlier = !on && !!x.done_on;
                            return (
                              <button key={x.item_id} type="button" disabled={earlier || locked}
                                title={earlier ? `Done ${shortDate(x.done_on)}` : undefined}
                                onClick={() => toggleItem(item.period_no, x.item_id)}
                                className="px-2.5 py-1 rounded-lg text-[12px] text-left"
                                style={{
                                  background: on ? "#F0FDFA" : "#F8FAFC",
                                  border: `1px solid ${on ? "#99F6E4" : "#E2E8F0"}`,
                                  color: on ? "#0F766E" : "#64748B",
                                }}>
                                {on || earlier ? "✓ " : ""}{x.item_text}{earlier ? ` · ${shortDate(x.done_on)}` : ""}
                              </button>
                            );
                          })}
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Save */}
      {!isLoading && day?.is_working_day && items.length > 0 && (
        <div className="sticky bottom-4">
          <button onClick={onSave} disabled={isSaving}
            className="w-full py-3.5 rounded-2xl text-sm font-bold text-white transition-all"
            style={{
              background: isSaving ? "#A5B4FC" : "linear-gradient(135deg,#6366F1,#8B5CF6)",
              cursor: isSaving ? "not-allowed" : "pointer",
              boxShadow: "0 8px 24px rgba(99,102,241,0.25)",
            }}>
            {isSaving ? "Saving…" : `Save ${saveCount || ""} ${saveCount === 1 ? "period" : "periods"}`.trim()}
          </button>
        </div>
      )}

      {/* Request correction */}
      {asking && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: "rgba(15,23,42,0.45)" }}
          onClick={() => !isAsking && setAsking(null)}>
          <div className="bg-white rounded-2xl p-5 w-full max-w-md" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-base font-bold mb-1" style={{ color: "#0F172A" }}>Request correction</h3>
            <p className="text-xs mb-3" style={{ color: "#64748B" }}>
              {asking.period_label || `P${asking.period_no}`} ·{" "}
              {classNames[asking.class_id] || asking.class_name || `Class ${asking.class_id}`} · {pretty(date)}
              {asking.status && <> · marked <strong>{STATUSES.find((s) => s.key === asking.status)?.label || asking.status}</strong></>}
            </p>
            <label className="text-xs font-semibold block mb-1" style={{ color: "#475569" }}>
              What needs to change, and why?
            </label>
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={500}
              placeholder="e.g. Marked Taught by mistake — only half the chapter was covered."
              className="w-full px-3 py-2 text-sm rounded-xl focus:outline-none"
              style={{ border: "1.5px solid #E2E8F0", color: "#0F172A" }} />
            {askError && <p className="text-xs mt-2" style={{ color: "#B91C1C" }}>{askError}</p>}
            <p className="text-[11px] mt-2" style={{ color: "#94A3B8" }}>
              The headmaster sees this request. Once approved, the period opens for 24 hours.
            </p>
            <div className="flex justify-end gap-2 mt-4">
              <button onClick={() => setAsking(null)} disabled={isAsking}
                className="px-4 py-2 rounded-lg text-sm cursor-pointer"
                style={{ color: "#475569", border: "1px solid #E2E8F0" }}>Cancel</button>
              <button onClick={sendAsk} disabled={isAsking}
                className="px-4 py-2 rounded-lg text-sm font-semibold text-white cursor-pointer"
                style={{ background: isAsking ? "#A5B4FC" : "#6366F1" }}>
                {isAsking ? "Sending…" : "Send request"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
