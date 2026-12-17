"use client";

import { useState, useEffect } from "react";
import { useAuth } from "@/context/AuthContext";
import ClassSelector from "@/components/layout/ClassSelector";
import { useRouter } from "next/navigation";

const API = process.env.NEXT_PUBLIC_API_BASE_URL;

export default function Header({ onMenuToggle }) {
  const { user, classes, activeClass } = useAuth();
  const router = useRouter();

  /* A teacher can take more than one subject in the same class, so join them
     rather than picking one. Falls back to the teacher record for anyone with
     no class map rows, which is how it behaved before. */
  const subjectLabel =
    (activeClass?.subjects?.length ? activeClass.subjects.join(", ") : null) ||
    user?.subject ||
    null;

  // Where this teacher is class teacher, across all their classes — not just
  // the selected one, since it is a fact about the teacher. e.g. "9th Grade-A".
  const classTeacherOf = (classes ?? [])
    .filter((c) => c.class_teacher_sections?.length)
    .map((c) => `${c.class_name || `Class ${c.class_id}`}-${c.class_teacher_sections.join("/")}`)
    .join(", ");
  const [notices, setNotices] = useState([]);
  // Opening the panel marks every announcement in it as read. What was read
  // is kept as notice ids, per teacher, in localStorage (so per device).
  //
  // It used to be a "last opened" timestamp, which broke two ways:
  //  - the key was read on first render, before AuthContext had loaded the
  //    user, so it read "..._anon" while writes went to "..._<email>" — every
  //    new login started from nothing and showed 9+ again;
  //  - notice_date is the event date, and a notice dated in the future stayed
  //    "newer than last opened" however often the panel was opened.
  const email = user?.email?.trim().toLowerCase() || "";
  const readKey = `swais_notices_read_${email}`;
  const [readIds, setReadIds] = useState([]);
  const [showNotices, setShowNotices] = useState(false);

  useEffect(() => {
    if (!email) return;
    try {
      const saved = JSON.parse(localStorage.getItem(readKey) || "[]");
      setReadIds(Array.isArray(saved) ? saved.map(String) : []);
    } catch { setReadIds([]); }   // private mode or bad JSON — show all as unread
  }, [email, readKey]);

  const unreadCount = notices.filter(n => !readIds.includes(String(n.notice_id))).length;

  const openNotices = () => {
    setShowNotices(v => {
      const next = !v;
      if (next && email) {
        const ids = notices.map(n => String(n.notice_id));
        try { localStorage.setItem(readKey, JSON.stringify(ids)); } catch { /* ignore */ }
        setReadIds(ids);
      }
      return next;
    });
  };

  // Keyed on email so a token set by AuthContext after this mounts (SSO
  // redirect) still gets a fetch.
  useEffect(() => {
    if (!email) return;
    const token = localStorage.getItem("swais_faculty_token");
    if (!token) return;
    fetch(`${API}/api/v1/notices`, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.ok ? r.json() : Promise.reject())
      .then(d => setNotices(d.notices || []))
      .catch(() => setNotices([]));
  }, [email]);


  return (
    <header
      className="sticky top-0 z-30 px-4 sm:px-6 py-3"
      style={{ background: "rgba(248,250,252,0.88)", backdropFilter: "blur(20px)", WebkitBackdropFilter: "blur(20px)", borderBottom: "1px solid rgba(99,102,241,0.1)" }}
    >
      <div className="flex items-center justify-between">
        {/* Left */}
        <div className="flex items-center gap-3">
          <button onClick={onMenuToggle} className="p-2 rounded-xl lg:hidden cursor-pointer transition-all" style={{ color: "#94A3B8" }}
            onMouseEnter={e => { e.currentTarget.style.background="#EEF2FF"; e.currentTarget.style.color="#6366F1"; }}
            onMouseLeave={e => { e.currentTarget.style.background="transparent"; e.currentTarget.style.color="#94A3B8"; }}
            aria-label="Toggle sidebar"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>

          {/* The class selector sits outside the hidden block, on purpose.
              Everything else here is context a teacher can do without on a
              small screen; the selector is a control, and hiding it left a
              teacher with two classes unable to switch at all on a phone —
              which is most of them, most of the time. */}
          {(classes?.length ?? 0) > 1 && (
            <div className="sm:hidden">
              <ClassSelector />
            </div>
          )}

          <div className="hidden sm:flex items-center gap-2.5 flex-wrap">
            {/* The subject the teacher takes in the *selected* class, not the
                one on their teacher record. Those differ for anyone teaching
                more than one class, and this chip sits beside the class
                selector — showing the primary subject next to a different
                class is what made marks go in under the wrong subject. */}
            {subjectLabel && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold" style={{ background: "#EEF2FF", color: "#6366F1" }}>
                <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 animate-pulse" />
                {subjectLabel}
              </span>
            )}
            {/* A teacher with several classes picks one here; everyone else sees
                the same static chip as before. */}
            {(classes?.length ?? 0) > 1 ? (
              <>
                <span style={{ color: "#CBD5E1" }}>·</span>
                <ClassSelector />
              </>
            ) : user?.class ? (
              <>
                <span style={{ color: "#CBD5E1" }}>·</span>
                <span className="text-xs font-medium" style={{ color: "#64748B" }}>
                  Class {user.class}{user?.section ? `-${user.section}` : ""}
                </span>
              </>
            ) : null}
            {user?.totalStudents != null && (
              <>
                <span style={{ color: "#CBD5E1" }}>·</span>
                <span className="flex items-center gap-1 text-xs font-medium" style={{ color: "#64748B" }}>
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13.5 7a2.5 2.5 0 11-5 0 2.5 2.5 0 015 0z" />
                  </svg>
                  {user.totalStudents} Students
                </span>
              </>
            )}
            {classTeacherOf && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold"
                style={{ background: "#ECFDF5", color: "#047857", border: "1px solid #A7F3D0" }}
                title="You are the class teacher of this class">
                Class Teacher · {classTeacherOf}
              </span>
            )}
            <span className="hidden md:inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold" style={{ background: "linear-gradient(135deg,#EEF2FF,#F5F3FF)", color: "#8B5CF6", border: "1px solid #DDD6FE" }}>
              ⚡ AI Active
            </span>
          </div>
        </div>

        {/* Right */}
        <div className="flex items-center gap-3">
          <div className="hidden sm:flex flex-col text-right">
            <p className="text-sm font-semibold leading-tight" style={{ color: "#0F172A", fontFamily: "var(--font-space-grotesk)" }}>
              {user?.name || ""}
            </p>
            <p className="text-[11px] leading-tight" style={{ color: "#94A3B8" }}>{user?.email || ""}</p>
          </div>

          {/* Announcements bell (read-only) */}
          <div className="relative">
            <button onClick={openNotices}
              className="relative p-2 rounded-xl cursor-pointer transition-all" style={{ color: "#94A3B8" }}
              onMouseEnter={e => { e.currentTarget.style.color="#6366F1"; e.currentTarget.style.background="#EEF2FF"; }}
              onMouseLeave={e => { e.currentTarget.style.color="#94A3B8"; e.currentTarget.style.background="transparent"; }}
              aria-label="Announcements" title="Announcements">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
              </svg>
              {unreadCount > 0 && (
                <span
                  className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full flex items-center justify-center text-[10px] font-bold text-white"
                  style={{ background: "#EF4444" }}
                  aria-label={`${unreadCount} unread announcements`}
                >
                  {unreadCount > 9 ? "9+" : unreadCount}
                </span>
              )}
            </button>

            {showNotices && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setShowNotices(false)} />
                <div className="absolute right-0 mt-2 w-80 max-h-[420px] overflow-y-auto rounded-2xl z-50"
                  style={{ background: "#fff", border: "1px solid #E2E8F0", boxShadow: "0 20px 45px rgba(15,23,42,0.15)" }}>
                  <div className="px-4 py-3 sticky top-0" style={{ background: "#fff", borderBottom: "1px solid #F1F5F9" }}>
                    <p className="text-sm font-bold" style={{ color: "#0F172A", fontFamily: "var(--font-space-grotesk)" }}>Announcements</p>
                  </div>
                  {notices.length === 0 ? (
                    <p className="px-4 py-10 text-center text-sm" style={{ color: "#94A3B8" }}>No announcements yet.</p>
                  ) : (
                    <ul>
                      {notices.map(n => (
                        <li key={n.notice_id} className="px-4 py-3" style={{ borderBottom: "1px solid #F8FAFC" }}>
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-sm font-semibold" style={{ color: "#0F172A" }}>{n.title}</p>
                            {n.notice_date && (
                              <span className="text-[11px] shrink-0 mt-0.5" style={{ color: "#94A3B8" }}>
                                {new Date(n.notice_date).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
                              </span>
                            )}
                          </div>
                          {n.text && <p className="text-xs mt-1" style={{ color: "#64748B" }}>{n.text}</p>}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </>
            )}
          </div>

          {/* Avatar with gradient ring */}
          <div className="relative">
            <div className="absolute -inset-0.5 rounded-full ai-gradient opacity-80 blur-[1px]" />
            <div className="relative w-9 h-9 rounded-full ai-gradient flex items-center justify-center text-white text-sm font-bold">
              {user?.avatar || ""}
            </div>
          </div>

        </div>
      </div>

      {/* Phones: the same details as the desktop chips, on a second line, so a
          teacher still sees which subject, class and section they are on.
          The class selector itself is already shown in the row above. */}
      <div className="sm:hidden mt-2 flex items-center gap-x-2 gap-y-1 flex-wrap text-[11px] font-medium" style={{ color: "#64748B" }}>
        {subjectLabel && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-semibold" style={{ background: "#EEF2FF", color: "#6366F1" }}>
            {subjectLabel}
          </span>
        )}
        {(classes?.length ?? 0) <= 1 && user?.class && (
          <span>Class {user.class}{user?.section ? `-${user.section}` : ""}</span>
        )}
        {user?.totalStudents != null && <span>· {user.totalStudents} Students</span>}
        {classTeacherOf && (
          <span className="inline-flex items-center px-2 py-0.5 rounded-full font-semibold"
            style={{ background: "#ECFDF5", color: "#047857", border: "1px solid #A7F3D0" }}>
            Class Teacher · {classTeacherOf}
          </span>
        )}
      </div>

    </header>
  );
}
