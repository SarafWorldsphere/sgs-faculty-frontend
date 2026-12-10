"use client";

/**
 * Messages — the teacher's side of the parent-teacher Communication Centre.
 *
 * Laid out like a phone inbox. On a phone the list and the open thread each
 * take the whole screen, with a back arrow in the thread; from md up they sit
 * side by side. The two-column grid used to apply at every width, so on a
 * phone the thread was squeezed into a strip beside the list.
 *
 * Parents start the conversation; a teacher reads and replies. Opening a
 * thread marks the parent's messages read, which is what clears the badge.
 *
 * Not scoped to the selected class: a parent writes to a teacher, so the
 * teacher should see the thread whichever class the child is in.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  fetchConversations,
  fetchConversation,
  replyToConversation,
} from "@/lib/api";
import Pagination from "@/components/ui/Pagination";

const CONVERSATIONS_PER_PAGE = 10;
const MESSAGES_PER_PAGE = 20;

function when(value) {
  if (!value) return "";
  const d = new Date(value);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
  const days = Math.floor((now - d) / 86400000);
  if (days < 7) return d.toLocaleDateString("en-IN", { weekday: "short" });
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

function timeOnly(value) {
  if (!value) return "";
  return new Date(value).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
}

/** "Today", "Yesterday", or "20 Nov 2026" — the divider between days. */
function dayLabel(value) {
  const d = new Date(value);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

function initials(name) {
  if (!name) return "?";
  return name.trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join("").toUpperCase();
}

// One colour per student, stable across renders, so a teacher with many
// threads can tell them apart at a glance.
const AVATARS = [
  ["#EEF2FF", "#4F46E5"], ["#F0FDF4", "#059669"], ["#FFF7ED", "#D97706"],
  ["#FDF4FF", "#7C3AED"], ["#ECFEFF", "#0891B2"], ["#FEF2F2", "#DC2626"],
];
function avatarColours(name) {
  let h = 0;
  for (const ch of name || "") h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATARS[h % AVATARS.length];
}

function Avatar({ name, size = 40 }) {
  const [bg, fg] = avatarColours(name);
  return (
    <div className="rounded-full flex items-center justify-center font-bold shrink-0"
      style={{ width: size, height: size, background: bg, color: fg, fontSize: size * 0.34 }}>
      {initials(name)}
    </div>
  );
}

export default function MessagesPage() {
  /* Each piece of state carries what it describes, so "loading" is derived
     rather than set synchronously inside an effect — and a slow response for a
     thread you have already navigated away from cannot land on the one you are
     now reading. */
  const [inbox, setInbox] = useState(null);     // { conversations, unread_total } | { error }
  const [openId, setOpenId] = useState(null);
  const [thread, setThread] = useState(null);   // { forId, data } | { forId, error }
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState(null);
  const [conversationPage, setConversationPage] = useState(1);
  const [messagePage, setMessagePage] = useState(1);

  const endRef = useRef(null);
  const inputRef = useRef(null);

  const loadInbox = useCallback(
    () =>
      fetchConversations()
        .then((d) => setInbox(d))
        .catch((e) => setInbox({ error: e?.message || "Could not load messages." })),
    []
  );

  useEffect(() => { loadInbox(); }, [loadInbox]);

  useEffect(() => {
    if (openId == null) return;
    let cancelled = false;
    fetchConversation(openId)
      .then((d) => {
        if (!cancelled) {
          setThread({ forId: openId, data: d });
          setMessagePage(Math.max(1, Math.ceil((d.messages?.length || 0) / MESSAGES_PER_PAGE)));
        }
      })
      .catch((e) => {
        if (!cancelled) {
          setThread({ forId: openId, error: e?.message || "Could not open this conversation." });
        }
      });
    return () => { cancelled = true; };
  }, [openId]);

  const ready = thread && thread.forId === openId;
  const threadData = ready ? thread.data : null;
  const threadError = ready ? thread.error : null;

  // Opening a thread marks the parent's messages read on the server, so the
  // badges have to be refetched to stop showing them as unread.
  useEffect(() => {
    if (threadData) loadInbox();
  }, [threadData, loadInbox]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [threadData]);

  // The reply box grows with what is typed, up to a few lines.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [draft]);

  const conversations = useMemo(() => inbox?.conversations ?? [], [inbox]);
  const loading = inbox === null;
  const error = inbox?.error ?? null;

  const unreadTotal = inbox?.unread_total ?? 0;
  const conversationTotalPages = Math.max(1, Math.ceil(conversations.length / CONVERSATIONS_PER_PAGE));
  const safeConversationPage = Math.min(conversationPage, conversationTotalPages);
  const visibleConversations = conversations.slice(
    (safeConversationPage - 1) * CONVERSATIONS_PER_PAGE,
    safeConversationPage * CONVERSATIONS_PER_PAGE
  );

  const open = useMemo(
    () => conversations.find((c) => c.conv_id === openId) ?? null,
    [conversations, openId]
  );

  const messages = threadData?.messages || [];
  const messageTotalPages = Math.max(1, Math.ceil(messages.length / MESSAGES_PER_PAGE));
  const safeMessagePage = Math.min(messagePage, messageTotalPages);
  const visibleMessages = messages.slice(
    (safeMessagePage - 1) * MESSAGES_PER_PAGE,
    safeMessagePage * MESSAGES_PER_PAGE
  );

  // Messages with a day divider wherever the date changes.
  const timeline = useMemo(() => {
    const out = [];
    let lastDay = null;
    for (const m of visibleMessages) {
      const day = m.created_at ? new Date(m.created_at).toDateString() : null;
      if (day && day !== lastDay) {
        out.push({ divider: true, key: `d-${day}`, label: dayLabel(m.created_at) });
        lastDay = day;
      }
      out.push({ key: m.message_id, m });
    }
    return out;
  }, [visibleMessages]);

  async function send(e) {
    e.preventDefault();
    const text = draft.trim();
    if (!text || sending || openId == null) return;
    setSending(true);
    setSendError(null);
    try {
      const msg = await replyToConversation(openId, text);
      setDraft("");
      // Append rather than refetch: the thread is already open and the server
      // returned the saved message, so there is nothing to go back for.
      setThread((t) =>
        t && t.data ? { ...t, data: { ...t.data, messages: [...(t.data.messages || []), msg] } } : t
      );
      setMessagePage(Math.max(1, Math.ceil(((threadData?.messages?.length || 0) + 1) / MESSAGES_PER_PAGE)));
      loadInbox();
    } catch (err) {
      setSendError(err?.message || "Could not send your reply.");
    } finally {
      setSending(false);
    }
  }

  const threadOpen = openId != null;
  // Fills the screen below the app header on a phone; a fixed share of it on
  // larger screens. dvh so the mobile address bar does not push the reply
  // box off the bottom.
  const panelHeight = "h-[calc(100dvh-8.5rem)] md:h-[calc(100dvh-13rem)] md:min-h-[480px]";

  return (
    <div className="max-w-7xl mx-auto space-y-4 animate-fade-in">

      {/* Page header — hidden on a phone while a thread is open, to give the
          conversation the room. */}
      <div className={threadOpen ? "hidden md:block" : ""}>
        <div className="flex items-center gap-2.5 mb-0.5">
          <div className="w-9 h-9 rounded-xl ai-gradient flex items-center justify-center shrink-0">
            <svg className="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.9 9.9 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
            </svg>
          </div>
          <h1 className="text-xl md:text-2xl font-bold" style={{ color: "#F1F5F9", fontFamily: "var(--font-space-grotesk)" }}>
            Messages
          </h1>
          {unreadTotal > 0 && (
            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full"
              style={{ background: "#FEF2F2", color: "#EF4444" }}>
              {unreadTotal} unread
            </span>
          )}
        </div>
        <p className="text-xs md:text-sm pl-[46px]" style={{ color: "#94A3B8" }}>
          Messages from parents about their children
        </p>
      </div>

      {loading ? (
        <div className="bg-white rounded-2xl p-12 text-center" style={{ border: "1px solid rgba(99,102,241,0.08)" }}>
          <div className="w-8 h-8 rounded-full ai-gradient mx-auto mb-3 animate-pulse" />
          <p className="text-sm" style={{ color: "#94A3B8" }}>Loading messages…</p>
        </div>
      ) : error ? (
        <div className="bg-white rounded-2xl p-8 text-center" style={{ border: "1px solid #FECACA" }}>
          <p className="text-sm" style={{ color: "#EF4444" }}>{error}</p>
        </div>
      ) : conversations.length === 0 ? (
        <div className="bg-white rounded-2xl p-12 text-center" style={{ border: "1px solid rgba(99,102,241,0.08)" }}>
          <p className="text-base font-semibold mb-1" style={{ color: "#0F172A" }}>No messages yet</p>
          <p className="text-sm" style={{ color: "#94A3B8" }}>
            When a parent writes to you about their child, the conversation appears here.
          </p>
        </div>
      ) : (
        <div className={`md:grid md:grid-cols-[minmax(260px,340px)_1fr] md:gap-4 ${panelHeight}`}>

          {/* Thread list — the whole screen on a phone until one is opened. */}
          <div className={`${threadOpen ? "hidden md:flex" : "flex"} flex-col h-full bg-white rounded-2xl overflow-hidden`}
            style={{ border: "1px solid rgba(99,102,241,0.08)" }}>
            <div className="px-4 py-3 flex items-center justify-between shrink-0"
              style={{ borderBottom: "1px solid #F1F5F9" }}>
              <p className="text-xs font-bold uppercase tracking-widest" style={{ color: "#94A3B8" }}>
                Conversations
              </p>
              <span className="text-[11px] font-semibold" style={{ color: "#94A3B8" }}>{conversations.length}</span>
            </div>
            <div className="flex-1 overflow-y-auto">
              {visibleConversations.map((c) => {
                const active = c.conv_id === openId;
                const unread = c.unread > 0;
                return (
                  <button key={c.conv_id} onClick={() => { setOpenId(c.conv_id); setMessagePage(1); }}
                    className="w-full text-left px-4 py-3.5 cursor-pointer transition-colors hover:bg-slate-50"
                    style={{
                      borderBottom: "1px solid #F1F5F9",
                      background: active ? "#EEF2FF" : undefined,
                      boxShadow: active ? "inset 3px 0 0 #6366F1" : undefined,
                    }}>
                    <div className="flex items-center gap-3">
                      <Avatar name={c.student_name} size={44} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <p className={`text-[15px] truncate ${unread ? "font-bold" : "font-semibold"}`}
                            style={{ color: "#0F172A" }}>
                            {c.student_name || "Student"}
                          </p>
                          <span className="text-[11px] shrink-0"
                            style={{ color: unread ? "#6366F1" : "#94A3B8", fontWeight: unread ? 700 : 400 }}>
                            {when(c.last_at)}
                          </span>
                        </div>
                        <p className="text-[13px] truncate" style={{ color: "#475569" }}>{c.subject}</p>
                        <div className="flex items-center justify-between gap-2 mt-0.5">
                          <p className={`text-[13px] truncate ${unread ? "font-semibold" : ""}`}
                            style={{ color: unread ? "#334155" : "#94A3B8" }}>
                            {c.last_sender === "TEACHER" ? "You: " : ""}{c.last_message}
                          </p>
                          {unread && (
                            <span className="min-w-[20px] h-5 px-1.5 text-[11px] font-bold rounded-full flex items-center justify-center shrink-0"
                              style={{ background: "#6366F1", color: "#FFFFFF" }}>
                              {c.unread}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
            <Pagination
              page={safeConversationPage}
              totalPages={conversationTotalPages}
              total={conversations.length}
              perPage={CONVERSATIONS_PER_PAGE}
              onChange={setConversationPage}
              noun="conversations"
            />
          </div>

          {/* Thread — the whole screen on a phone once opened. */}
          <div className={`${threadOpen ? "flex" : "hidden md:flex"} flex-col h-full bg-white rounded-2xl overflow-hidden`}
            style={{ border: "1px solid rgba(99,102,241,0.08)" }}>
            {openId == null ? (
              <div className="flex-1 flex flex-col items-center justify-center px-6 text-center">
                <div className="w-14 h-14 rounded-2xl ai-gradient opacity-30 mb-3" />
                <p className="text-sm font-semibold" style={{ color: "#475569" }}>No conversation open</p>
                <p className="text-xs mt-1" style={{ color: "#94A3B8" }}>Pick one from the list to read and reply.</p>
              </div>
            ) : (
              <>
                {/* Thread header with a back arrow on a phone. */}
                <div className="px-3 md:px-5 py-3 flex items-center gap-3 shrink-0"
                  style={{ borderBottom: "1px solid rgba(99,102,241,0.1)" }}>
                  <button type="button" onClick={() => setOpenId(null)} aria-label="Back to conversations"
                    className="md:hidden w-9 h-9 -ml-1 rounded-full flex items-center justify-center cursor-pointer hover:bg-slate-100 shrink-0">
                    <svg className="w-5 h-5" fill="none" stroke="#334155" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M15 19l-7-7 7-7" />
                    </svg>
                  </button>
                  <Avatar name={threadData?.student_name || open?.student_name} size={38} />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold truncate" style={{ color: "#0F172A" }}>
                      {threadData?.subject || open?.subject || "Conversation"}
                    </p>
                    <p className="text-xs truncate" style={{ color: "#94A3B8" }}>
                      {threadData?.student_name || open?.student_name}
                      {threadData?.student_class ? ` · ${threadData.student_class}` : ""}
                      {threadData?.category ? ` · ${threadData.category}` : ""}
                    </p>
                  </div>
                </div>

                {!ready ? (
                  <div className="flex-1 flex items-center justify-center">
                    <p className="text-sm" style={{ color: "#94A3B8" }}>Loading conversation…</p>
                  </div>
                ) : threadError ? (
                  <div className="flex-1 flex items-center justify-center px-6 text-center">
                    <p className="text-sm" style={{ color: "#EF4444" }}>{threadError}</p>
                  </div>
                ) : (
                  <>
                    <div className="flex-1 overflow-y-auto px-3 md:px-5 py-4 flex flex-col gap-2"
                      style={{ background: "#F8FAFC" }}>
                      {timeline.map((item) => {
                        if (item.divider) {
                          return (
                            <div key={item.key} className="self-center my-1">
                              <span className="text-[11px] font-semibold px-3 py-1 rounded-full"
                                style={{ background: "#E2E8F0", color: "#64748B" }}>
                                {item.label}
                              </span>
                            </div>
                          );
                        }
                        const m = item.m;
                        const mine = m.sender_type === "TEACHER";
                        return (
                          <div key={item.key}
                            className="max-w-[85%] md:max-w-[70%] px-3.5 py-2 shadow-sm"
                            style={{
                              alignSelf: mine ? "flex-end" : "flex-start",
                              background: mine ? "linear-gradient(135deg,#6366F1,#8B5CF6)" : "#FFFFFF",
                              border: mine ? "none" : "1px solid #E2E8F0",
                              borderRadius: mine ? "18px 18px 4px 18px" : "18px 18px 18px 4px",
                            }}>
                            {!mine && (
                              <p className="text-[11px] font-bold mb-0.5" style={{ color: "#6366F1" }}>
                                {m.sender_name || "Parent"}
                              </p>
                            )}
                            <p className="text-sm whitespace-pre-wrap break-words"
                              style={{ color: mine ? "#FFFFFF" : "#0F172A" }}>
                              {m.message}
                            </p>
                            <p className="text-[10px] mt-0.5 text-right"
                              style={{ color: mine ? "rgba(255,255,255,0.75)" : "#94A3B8" }}>
                              {timeOnly(m.created_at)}
                            </p>
                          </div>
                        );
                      })}
                      <div ref={endRef} />
                    </div>
                    <Pagination
                      page={safeMessagePage}
                      totalPages={messageTotalPages}
                      total={messages.length}
                      perPage={MESSAGES_PER_PAGE}
                      onChange={setMessagePage}
                      noun="messages"
                    />

                    <form onSubmit={send} className="px-3 py-2.5 flex items-end gap-2 shrink-0 bg-white"
                      style={{ borderTop: "1px solid rgba(99,102,241,0.1)" }}>
                      <textarea
                        ref={inputRef}
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        onKeyDown={(e) => {
                          // Enter sends, Shift+Enter makes a new line — what a
                          // teacher typing a quick reply expects.
                          if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(e); }
                        }}
                        rows={1}
                        placeholder={`Reply to ${open?.student_name ? open.student_name + "'s parent" : "the parent"}…`}
                        aria-label="Your reply"
                        className="flex-1 min-w-0 resize-none rounded-3xl px-4 py-2.5 text-[15px] md:text-sm outline-none"
                        style={{ background: "#F1F5F9", border: "1px solid #E2E8F0", color: "#0F172A", maxHeight: 120 }}
                      />
                      <button type="submit" disabled={sending || !draft.trim()} aria-label="Send"
                        className="w-11 h-11 rounded-full flex items-center justify-center shrink-0 transition-all"
                        style={{
                          background: !draft.trim() ? "#E2E8F0" : "linear-gradient(135deg,#6366F1,#8B5CF6)",
                          cursor: sending || !draft.trim() ? "not-allowed" : "pointer",
                        }}>
                        {sending ? (
                          <span className="w-4 h-4 rounded-full border-2 border-white border-t-transparent animate-spin" />
                        ) : (
                          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24"
                            stroke={!draft.trim() ? "#94A3B8" : "#FFFFFF"}>
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2}
                              d="M5 12h14M13 6l6 6-6 6" />
                          </svg>
                        )}
                      </button>
                    </form>
                    {sendError && (
                      <p className="px-4 pb-2 text-xs bg-white" style={{ color: "#EF4444" }}>{sendError}</p>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
