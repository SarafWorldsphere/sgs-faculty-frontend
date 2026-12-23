"use client";

/**
 * ============================================================
 * API Integration Layer — SWAIS Faculty Module
 * ============================================================
 * All calls go to the FastAPI backend at NEXT_PUBLIC_API_BASE_URL.
 * JWT token is read from localStorage (set by AuthContext on login).
 * ============================================================
 */

import { clearActiveClass, withClass } from "@/lib/activeClass";

// Every path below already begins with /api/v1, so this is the *origin* the
// backend sits on — nothing more. A deployment that serves the API from the
// same domain (nginx proxying /api/v1) wants this empty, which makes the calls
// relative and correct on whatever host the app is served from.
//
// ?? and not ||: an empty string is a deliberate "same origin", and || treats
// it as missing and falls back to localhost. Setting the variable to /api/v1
// to express the same intent is what broke the demo box — the path was then
// added twice and every call 404'd as /api/v1/api/v1/...
const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

// Where to send the user once their session ends — the login app.
// Comes from the environment so each deployment points at its own login app.
// The fallback is a relative path, which resolves against whatever domain this
// app is served from, so it is never a hardcoded host.
export const LOGIN_URL = process.env.NEXT_PUBLIC_LOGIN_URL || "/";

const TOKEN_KEY = "swais_faculty_token";

// ── Helpers ──────────────────────────────────────────────────────────────────

function getToken() {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(TOKEN_KEY);
}

/**
 * A sentence a teacher can read, from whatever shape the error arrived in.
 *
 * FastAPI returns `detail` as a string for a raised HTTPException, but as an
 * *array of objects* for a validation failure — one per field, each with loc,
 * msg and type. Passing that straight to new Error() produced the literal
 * text "[object Object]" on screen, which told the teacher nothing and hid
 * the real reason the paper would not generate.
 */
async function errorMessage(res) {
  const fallback = `HTTP ${res.status}`;
  let body;
  try {
    body = await res.json();
  } catch {
    return fallback;
  }

  const detail = body?.detail ?? body?.error ?? body?.message;
  if (!detail) return fallback;
  if (typeof detail === "string") return detail;

  // Validation errors: "totalMarks: field required", joined.
  if (Array.isArray(detail)) {
    const parts = detail
      .map((d) => {
        if (typeof d === "string") return d;
        const field = Array.isArray(d?.loc) ? d.loc.filter((p) => p !== "body").join(".") : "";
        const msg = d?.msg || d?.message || "";
        return [field, msg].filter(Boolean).join(": ");
      })
      .filter(Boolean);
    if (parts.length) return parts.join("; ");
  }

  if (typeof detail === "object") {
    const msg = detail.msg || detail.message || detail.error;
    if (typeof msg === "string") return msg;
  }
  return fallback;
}

async function request(path, options = {}) {
  const token = getToken();
  const headers = {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...options.headers,
  };

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });

  if (!res.ok) {
    // 401 on a protected endpoint means token is invalid/expired — clear session and send to login
    // Skip this for the login endpoint itself (it legitimately returns 401 for bad credentials)
    if (res.status === 401 && !path.includes("/auth/login")) {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem("swais_faculty_auth");
      localStorage.removeItem("swais_faculty_session_expires_at");
      if (typeof window !== "undefined") {
        window.location.href = LOGIN_URL;
      }
    }
    const err = new Error(await errorMessage(res));
    err.status = res.status;   // mark as an HTTP error so callers can distinguish from network errors
    throw err;
  }

  // 204 No Content — no body
  if (res.status === 204) return null;
  return res.json();
}

// ── Auth ──────────────────────────────────────────────────────────────────────

/**
 * Authenticate teacher — POST /api/v1/auth/login
 * Stores JWT in localStorage on success.
 */
export async function loginTeacher(email, password) {
  try {
    const data = await request("/api/v1/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });

    // Persist token separately so request() can pick it up
    localStorage.setItem(TOKEN_KEY, data.access_token);

    // Build a user object matching what the rest of the frontend expects
    const user = {
      id: `T${String(data.teacher_id).padStart(3, "0")}`,
      teacher_id: data.teacher_id,
      name: data.name,
      email: data.email,
      avatar: data.avatar_initials || data.name.slice(0, 2).toUpperCase(),
      subject: data.subject,
      class: data.class_assigned,
      section: data.section,
      school: data.school_name,
      totalStudents: data.total_students ?? null,
      // Every class this teacher takes. One entry for a single-class teacher,
      // so the header can simply hide the selector when there is nothing to pick.
      classes: data.classes ?? [],
    };

    return { success: true, user };
  } catch (err) {
    // Surface the real error — no offline/demo fallback.
    if (err.status) {
      return { success: false, error: err.message || "Invalid email or password." };
    }
    return { success: false, error: "Unable to reach the server. Please try again." };
  }
}

/**
 * Fetch current user profile from token — GET /api/v1/auth/me
 * Called on app load when a JWT exists but no user profile is cached.
 */
function toProfile(data) {
  return {
    id: `T${String(data.teacher_id).padStart(3, "0")}`,
    teacher_id: data.teacher_id,
    name: data.name,
    email: data.email,
    avatar: data.avatar_initials || data.name.slice(0, 2).toUpperCase(),
    subject: data.subject,
    class: data.class_assigned,
    section: data.section,
    school: data.school_name,
    totalStudents: data.total_students ?? null,
    classes: data.classes ?? [],
  };
}

export async function fetchMe() {
  try {
    // Carries the selected class, so the class name and headcount in the header
    // describe the class the teacher is actually looking at.
    const data = await request(withClass("/api/v1/auth/me"));
    return toProfile(data);
  } catch (err) {
    // A stored class the teacher is no longer assigned to — reassignment, or a
    // deleted map row. Forget the selection and fall back to their primary
    // class rather than leaving the app stuck on a class it cannot read.
    if (err?.status === 403) {
      clearActiveClass();
      try {
        return toProfile(await request("/api/v1/auth/me"));
      } catch {
        return null;
      }
    }
    return null;
  }
}

/**
 * Log out — POST /api/v1/auth/logout then clear local token.
 */
export async function logoutTeacher() {
  try {
    await request("/api/v1/auth/logout", { method: "POST" });
  } catch {
    /* ignore server errors on logout */
  } finally {
    localStorage.removeItem(TOKEN_KEY);
  }
}

// ── Notes ─────────────────────────────────────────────────────────────────────

/**
 * Fetch all notes for the current teacher — GET /api/v1/notes
 */
export async function fetchNotes() {
  // Carries the selected class, so a teacher with two classes sees the notes
  // for the one they are working on rather than both sets mixed together.
  const data = await request(withClass("/api/v1/notes"));
  return data.notes; // array of NoteOut
}

/**
 * Create a new note — POST /api/v1/notes
 */
export async function createNote(noteData) {
  return request(withClass("/api/v1/notes"), {
    method: "POST",
    body: JSON.stringify({
      title: noteData.title,
      content: noteData.content || null,
      chapter: noteData.chapter,
      content_type: noteData.contentType || "typed",
      canvas_image_url: noteData.canvasImageUrl || null,
      tags: noteData.tags || [],
    }),
  });
}

/**
 * Update an existing note — PUT /api/v1/notes/:numericId
 * Accepts id in "N123" format (strips the "N" prefix).
 */
export async function updateNote(id, updates) {
  const numericId = String(id).replace(/^N/, "");
  return request(`/api/v1/notes/${numericId}`, {
    method: "PUT",
    body: JSON.stringify({
      title: updates.title,
      content: updates.content,
      chapter: updates.chapter,
      content_type: updates.contentType,
      canvas_image_url: updates.canvasImageUrl,
      tags: updates.tags,
    }),
  });
}

/**
 * Delete a note — DELETE /api/v1/notes/:numericId
 */
export async function deleteNote(id) {
  const numericId = String(id).replace(/^N/, "");
  await request(`/api/v1/notes/${numericId}`, { method: "DELETE" });
  return { success: true };
}

// ── Chapters ──────────────────────────────────────────────────────────────────

/**
 * Fetch chapter list — GET /api/v1/chapters
 */
export async function fetchChapters() {
  // Scoped to the class being worked in. Without it a teacher taking four
  // classes got every chapter of all four in one list, and switching class in
  // the header changed nothing.
  const data = await request(withClass("/api/v1/chapters"));
  return data.chapters;
}

/**
 * Fetch a single chapter's full text — GET /api/v1/chapters/:id
 */
export async function fetchChapterDetail(chapterId) {
  return request(`/api/v1/chapters/${chapterId}`);
}

// ── Classes / subjects (cascading selection) ─────────────────────────────────

/** GET /api/v1/classes */
export async function fetchClasses() {
  const data = await request("/api/v1/classes");
  return data.classes;
}

/** GET /api/v1/subjects?class_id= */
export async function fetchSubjects(classId) {
  const qs = classId ? `?class_id=${classId}` : "";
  const data = await request(`/api/v1/subjects${qs}`);
  return data.subjects;
}

/** GET /api/v1/chapters?subject_id= */
export async function fetchChaptersBySubject(subjectId, classId = null) {
  // Without class_id the API scopes to the teacher's primary class, so a
  // subject in her second section (6th B Social for a 6th A teacher) came back
  // as "subject_not_assigned_to_teacher". Send the class the picker chose.
  const qs = new URLSearchParams({ subject_id: subjectId });
  if (classId) qs.set("class_id", classId);
  const data = await request(`/api/v1/chapters?${qs}`);
  return data.chapters;
}

// ── Chapter study material (PDFs) ────────────────────────────────────────────

/** GET /api/v1/chapters/:id/files */
export async function fetchChapterFiles(chapterId) {
  const data = await request(`/api/v1/chapters/${chapterId}/files`);
  return data.files;
}

/**
 * Upload / replace a study-material PDF. Uses multipart, so the Content-Type
 * header is left to the browser (it must set the multipart boundary).
 */
async function uploadRequest(path, file, method = "POST") {
  const token = getToken();
  const body = new FormData();
  body.append("file", file);

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body,
  });

  if (!res.ok) {
    const err = new Error(await errorMessage(res));
    err.status = res.status;
    throw err;
  }
  return res.status === 204 ? null : res.json();
}

/** POST /api/v1/chapters/:id/files */
export async function uploadChapterFile(chapterId, file) {
  return uploadRequest(`/api/v1/chapters/${chapterId}/files`, file, "POST");
}

/** PUT /api/v1/chapters/files/:fileId — replaces, old copy kept as Inactive */
export async function replaceChapterFile(fileId, file) {
  return uploadRequest(`/api/v1/chapters/files/${fileId}`, file, "PUT");
}

/** DELETE /api/v1/chapters/files/:fileId — soft delete */
export async function deleteChapterFile(fileId) {
  return request(`/api/v1/chapters/files/${fileId}`, { method: "DELETE" });
}

/**
 * Fetch teacher profile from stored login data (no extra API call needed).
 * Profile is already returned at login and stored in AuthContext.
 */
export async function fetchTeacherProfile() {
  // Profile already in localStorage via AuthContext — no need to re-fetch.
  return null;
}

/* ─── Question papers (auto test) ───────────────────────────────────────────
   Generated papers are not stored until the teacher saves one. Saved papers
   are what the two printouts work from. */

/**
 * Ask the AI for a paper.
 *
 * `config` is what the Configure screen produced. The whole of it is sent:
 * the backend forwards what the AI service reads today and ignores the rest,
 * so the screen can ship before the generator is rebuilt around blueprints.
 */
export async function generateQuestionPaper(config) {
  const competitive = config.testType === "competitive";
  return request(competitive ? "/api/v1/question-papers/generate-competitive"
                             : "/api/v1/question-papers/generate", {
    method: "POST",
    body: JSON.stringify({
      // What the backend accepts today. chapterId is the first chapter, so a
      // single-chapter paper keeps working against the current endpoint while
      // chapterIds waits on the AI service.
      chapterId: config.chapterIds?.[0] ?? null,
      difficulty: dominantDifficulty(config.difficultyMix),
      totalMarks: config.totalMarks,
      questionType: null,

      // The new shape.
      chapterIds: config.chapterIds ?? [],
      examType: config.examType,
      classLevel: config.classLevel,
      subject: config.subject,
      difficultyMix: config.difficultyMix,
      blueprint: config.blueprint,
      minutes: config.minutes,
      negativeMarking: config.negativeMarking,
      examTarget: config.examTarget,
      questionCount: config.questionCount,
      marksEach: config.marksEach,
    }),
  });
}

/**
 * One replacement question, for Rewrite and Replace.
 *
 * Same type and same marks as the one it replaces, so the blueprint total
 * never moves. The endpoint does not exist on the AI service yet; until it
 * does this throws and the review screen says so, rather than silently
 * leaving the question as it was.
 */
export async function regenerateQuestion({ type, marks, chapterIds, difficulty, exclude }) {
  return request("/api/v1/question-papers/question", {
    method: "POST",
    body: JSON.stringify({ type, marks, chapterIds, difficulty, exclude: exclude ?? [] }),
  });
}

/**
 * Which question types the AI can write today.
 *
 * A missing endpoint is a normal answer — the caller falls back to the types
 * the service has always returned — so this resolves null rather than throwing
 * on a 404.
 */
export async function fetchQuestionTypeCapabilities() {
  try {
    const data = await request("/api/v1/question-papers/capabilities");
    return Array.isArray(data?.questionTypes) ? data.questionTypes : null;
  } catch {
    return null;
  }
}

/** Hardest last, so a tie can be broken towards the harder level. */
const DIFFICULTY_RANK = { Easy: 0, Medium: 1, Hard: 2 };

/**
 * The single difficulty to send to an API that only accepts one of them.
 *
 * The competitive mix is Easy 20 / Medium 40 / Hard 40, so the top two tie.
 * Sorting on share alone left that tie to array order, which put Medium
 * first — a competitive paper asked for at the same difficulty as a weekly
 * test, with the Hard share on screen having no effect. Ties now go to the
 * harder level, which is the safer way to be wrong about an exam paper.
 */
function dominantDifficulty(mix) {
  if (!mix) return "Medium";
  const ranked = Object.entries(mix).sort(
    (a, b) => b[1] - a[1] || (DIFFICULTY_RANK[b[0]] ?? 0) - (DIFFICULTY_RANK[a[0]] ?? 0)
  );
  return ranked[0]?.[0] ?? "Medium";
}

export async function saveQuestionPaper(paper) {
  // paper: { title, chapterId, subject, difficulty, totalMarks, questionType, paperText | questions }
  return request("/api/v1/question-papers", { method: "POST", body: JSON.stringify(paper) });
}

export async function fetchQuestionPapers() {
  const data = await request("/api/v1/question-papers");
  return data?.papers ?? [];
}

export async function fetchQuestionPaper(id) {
  return request(`/api/v1/question-papers/${id}`);
}

export async function deleteQuestionPaper(id) {
  return request(`/api/v1/question-papers/${id}`, { method: "DELETE" });
}

/** Turn a saved paper into an assignment for the class being worked in. */
export async function assignQuestionPaper(paper, dueDate) {
  return request(withClass("/api/v1/assignments"), {
    method: "POST",
    body: JSON.stringify({
      title: paper.title,
      text: paper.paper_text || (Array.isArray(paper.questions)
        ? paper.questions.map((q, i) => `${i + 1}. ${q.question ?? q.text ?? ""}`).join("\n")
        : null),
      due_date: dueDate,
    }),
  });
}

/* ─── Parent notifications ──────────────────────────────────────────────────
   The teacher's record of what was sent to a student's parents. `sent_via` is
   "manual" — the row is the record, not proof of delivery. */

export async function sendParentNotification({ studentId, type, message }) {
  // The class is sent so the backend checks the child is on that class's roll.
  return request(withClass("/api/v1/parent-notifications"), {
    method: "POST",
    body: JSON.stringify({ student_id: studentId, notification_type: type, message }),
  });
}

export async function fetchParentNotifications(studentId) {
  const qs = studentId ? `?student_id=${studentId}` : "";
  const data = await request(`/api/v1/parent-notifications${qs}`);
  return data?.notifications ?? [];
}

/** Who an assignment went to, with what each student submitted. */
export async function fetchAssignmentStudents(assignmentId) {
  return request(withClass(`/api/v1/assignments/${assignmentId}/students`));
}

/* ── Parent conversations ────────────────────────────────────────────────────
   The teacher's side of the Communication Centre. A parent starts a thread
   about their child and addresses it to one teacher; these read it and reply.

   Deliberately not class-scoped: a parent writes to a *teacher*, and that
   teacher should see the thread whichever class the child is in. So no
   withClass() here, unlike most of the calls above. */

export async function fetchConversations() {
  return request("/api/v1/conversations");
}

/** The full thread. Fetching it marks the parent's messages as read. */
export async function fetchConversation(convId) {
  return request(`/api/v1/conversations/${convId}`);
}

export async function replyToConversation(convId, message) {
  return request(`/api/v1/conversations/${convId}/messages`, {
    method: "POST",
    body: JSON.stringify({ message }),
  });
}

/** Every test in one subject for one month, with student-wise marks.
 *  month is YYYY-MM; omit subject for every subject. */
export async function fetchMonthlyMarks(month, subject) {
  const qs = new URLSearchParams({ month });
  if (subject && subject !== "all") qs.set("subject", subject);
  return request(withClass(`/api/v1/assessments/monthly?${qs.toString()}`));
}

/**
 * This school's test types and competitive patterns.
 *
 * These used to be constants in the bundle, identical for every tenant.
 * They now come from the backend so a school can set its own marks totals
 * and question mixes.
 *
 * Resolves null rather than throwing: the Auto Test screen falls back to the
 * built-in defaults, which is better than a Configure step that will not
 * draw because a lookup failed.
 */
export async function fetchExamBlueprints(classId) {
  try {
    const qs = classId ? `?class_id=${encodeURIComponent(classId)}` : "";
    const data = await request(`/api/v1/exam-blueprints${qs}`);
    if (!data || !Array.isArray(data.testTypes)) return null;
    return {
      testTypes: data.testTypes,
      examPatterns: data.examPatterns ?? [],
      locked: Boolean(data.locked),
      // The school has formats, only none for this class.
      noneForClass: data.testTypes.length === 0 && Boolean(data.schoolConfigured),
    };
  } catch {
    return null;
  }
}

/**
 * Which features this school has switched on, e.g. { faculty_auto_test: true }.
 *
 * Asked once per page load. A failed lookup reads as "everything on", which
 * is what every school had before the switch existed; the backend still
 * refuses a feature that is really off.
 */
let featuresPromise = null;
export function fetchSchoolFeatures() {
  if (!featuresPromise) {
    featuresPromise = request("/api/v1/school-features")
      .then((d) => (d && typeof d === "object" ? d : {}))
      .catch(() => { featuresPromise = null; return {}; });
  }
  return featuresPromise;
}

// ── Lesson plan items: sub-topics and activities ────────────────────────────

/**
 * The checklist for a class and subject — what a lesson plan says should be
 * covered, and how far through the syllabus this class is.
 *
 * `period_no` narrows sub-topics to the ones a plan placed in that period;
 * items the plan could not place are always returned, so a period is never
 * left with nothing to tick.
 *
 * Resolves to empty rather than throwing. Daily Marking must still let a
 * teacher record taught / partly / not taken when no lesson plan exists for
 * the subject, which is most of them today — the checklist is an addition to
 * marking, never a precondition for it.
 */
export async function fetchLessonPlanItems({ classId, subjectId, periodNo, planId, logDate, logPeriod } = {}) {
  if (!classId || !subjectId) return { subtopics: [], activities: [], completion_percent: 0 };
  try {
    const qs = new URLSearchParams({ class_id: classId, subject_id: subjectId });
    if (periodNo != null) qs.set("period_no", periodNo);
    // One chapter's checklist. The server falls back to the whole subject
    // when no item is linked to this plan yet.
    if (planId != null) qs.set("plan_id", planId);
    // The period being marked, so the server can tell today's ticks from earlier days'.
    if (logDate) qs.set("log_date", logDate);
    if (logPeriod != null) qs.set("log_period", logPeriod);
    const data = await request(`/api/v1/lesson-plans/items?${qs.toString()}`);
    return {
      subtopics: data?.subtopics ?? [],
      activities: data?.activities ?? [],
      extras: data?.extras ?? [],
      completion_percent: data?.completion_percent ?? 0,
    };
  } catch {
    return { subtopics: [], activities: [], extras: [], completion_percent: 0 };
  }
}

/**
 * Record what was covered in one period.
 *
 * The complete selection is sent, not a single tick: the server replaces that
 * period's rows with what is sent, which is what makes unticking work and a
 * correction idempotent rather than additive.
 */
export async function logLessonPlanItems({ logDate, periodNo, classId, subjectId, itemIds }) {
  return request("/api/v1/lesson-plans/items/log", {
    method: "POST",
    body: JSON.stringify({
      log_date: logDate,
      period_no: periodNo,
      class_id: classId,
      subject_id: subjectId,
      item_ids: itemIds ?? [],
    }),
  });
}
