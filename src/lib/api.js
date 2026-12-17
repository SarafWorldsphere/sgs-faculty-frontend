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

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000";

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

/**
 * GET /api/v1/chapters?subject_id=&class_id=
 *
 * class_id is not optional in practice. Omitting it makes the backend fall
 * back to the teacher's *primary* class, so a teacher who picked any other
 * class had their choice silently evaluated against a class they were not
 * looking at — the subject came back "not assigned to teacher" and the
 * chapter dropdown was empty with no error. fetchSubjects above has always
 * passed it; this call was the one that dropped it.
 */
export async function fetchChaptersBySubject(subjectId, classId) {
  const qs = new URLSearchParams({ subject_id: String(subjectId) });
  if (classId) qs.set("class_id", String(classId));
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
    if (!Array.isArray(data?.questionTypes)) return null;
    // The backend sends objects ({ id, label, aiGenerated }); the caller checks
    // ids with includes(), so objects marked every type "Waiting on AI service".
    return data.questionTypes
      .filter((t) => typeof t === "string" || t?.aiGenerated !== false)
      .map((t) => (typeof t === "string" ? t : t?.id))
      .filter(Boolean);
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

/**
 * Open one student's submitted file in a new tab.
 *
 * Fetched rather than linked, because the endpoint needs the Authorization
 * header and a plain anchor cannot send one. The blob URL is revoked on a
 * timer: revoking immediately races the tab that is still loading it, and
 * never revoking leaks the file for as long as the page is open.
 *
 * The tab is opened *before* the fetch, while the click still counts as a
 * user gesture, and pointed at the file once it arrives. Opening it after the
 * `await` (as this used to) is a popup the browser may block — Safari always
 * does, Chrome once the download outlasts its gesture window — and with
 * "noopener" window.open returns null either way, so the block was silent:
 * the teacher clicked and nothing happened. If the tab is blocked even so,
 * the file is downloaded instead of being lost.
 */
export async function openSubmissionFile(assignmentId, studentId, fileName) {
  const tab = window.open("", "_blank");
  if (tab) tab.opener = null;   // what "noopener" did, without losing the handle

  try {
    // Not request(): that parses the body as JSON, and this one returns a PDF
    // or an image. The token is attached the same way request() does it.
    const path = withClass(
      `/api/v1/assignments/${assignmentId}/submissions/${studentId}/file`
    );
    const token = getToken();
    const res = await fetch(`${API_BASE}${path}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      let detail = `Could not open the file (${res.status})`;
      try { detail = (await res.json())?.detail || detail; } catch { /* not JSON */ }
      throw new Error(detail);
    }
    const blob = await res.blob();
    const href = URL.createObjectURL(blob);
    if (tab && !tab.closed) {
      tab.location.href = href;
    } else {
      const a = document.createElement("a");
      a.href = href;
      a.download = fileName || `submission-${studentId}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
    setTimeout(() => URL.revokeObjectURL(href), 60_000);
  } catch (err) {
    // Don't leave an empty tab behind the error the modal is about to show.
    if (tab && !tab.closed) tab.close();
    throw err;
  }
}

/** Record marks and feedback against one student's submission. */
export async function saveSubmissionReview(assignmentId, studentId, review) {
  return request(
    withClass(`/api/v1/assignments/${assignmentId}/submissions/${studentId}`),
    { method: "PATCH", body: JSON.stringify(review) }
  );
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
 * The configured test types and competitive patterns for Auto Test.
 *
 * These used to be constants in the bundle. They now come from the backend
 * so marks totals and question mixes can change without a deploy.
 *
 * Resolves null rather than throwing: the Auto Test screen falls back to the
 * built-in defaults, which is better than a Configure step that will not
 * draw because a lookup failed.
 */
export async function fetchExamBlueprints() {
  try {
    const data = await request("/api/v1/exam-blueprints");
    if (!data || !Array.isArray(data.testTypes) || data.testTypes.length === 0) return null;
    return { testTypes: data.testTypes, examPatterns: data.examPatterns ?? [] };
  } catch {
    return null;
  }
}
