"use client";

/**
 * The AI's reading of a class or a student, laid out as a report.
 *
 * This used to be the whole response in a single <p> with whitespace-pre-wrap:
 * headings, bullets, the overall percentage and the recommendation all set in
 * the same size and weight, so there was nothing for the eye to land on and a
 * teacher had to read every line to find the one that mattered.
 *
 * The text is structured — the service writes "Strengths:" headings, "• "
 * bullets, indented notes under a bullet, "Overall: 72%" pairs and a closing
 * "Recommendation:" — so it is parsed into those parts and each is given its
 * own shape.
 *
 * The parser never loses anything. A line it does not recognise still renders
 * as a paragraph, and when a response has no structure at all the panel falls
 * back to exactly the old plain-text rendering. A change of wording at the AI
 * service can make this plainer; it cannot make it blank.
 */

import { useId, useState } from "react";

/* ── Parsing ──────────────────────────────────────────────────────────── */

export function parseInsights(text) {
  const lines = String(text || "").replace(/\r/g, "").split("\n");
  const lead = [];
  const stats = [];
  const sections = [];
  let recommendation = null;
  let current = null;
  let seenStructure = false;

  const push = (item) => {
    if (!current) { current = { title: null, items: [] }; sections.push(current); }
    current.items.push(item);
  };

  for (const raw of lines) {
    if (!raw.trim()) continue;
    const line = raw.trim();

    // Bullet first: a bullet may itself contain a colon
    // ("• General Curriculum: ..."), and must not be read as a heading.
    const bullet = line.match(/^[•\-*]\s+(.*)$/);
    if (bullet) { seenStructure = true; push({ text: bullet[1], note: null }); continue; }

    // An indented line after a bullet is that bullet's note, not a new point.
    if (/^\s{2,}/.test(raw) && current && current.items.length) {
      const last = current.items[current.items.length - 1];
      last.note = last.note ? `${last.note} ${line}` : line;
      continue;
    }

    // "Strengths:" on its own line opens a section.
    const heading = line.match(/^([A-Za-z][^:]{0,40}):$/);
    if (heading) {
      seenStructure = true;
      current = { title: heading[1], items: [] };
      sections.push(current);
      continue;
    }

    // "Overall: 72%" — a stat before any section, a point after one.
    const kv = line.match(/^([A-Za-z][^:]{0,40}):\s+(.+)$/);
    if (kv) {
      if (/^recommendations?$/i.test(kv[1])) { recommendation = kv[2]; seenStructure = true; continue; }
      if (sections.length === 0) { stats.push({ label: kv[1], value: kv[2] }); continue; }
      push({ text: line, note: null });
      continue;
    }

    if (sections.length === 0) lead.push(line);
    else push({ text: line, note: null });
  }

  return { lead, stats, sections, recommendation, ok: seenStructure };
}

/* A section's colour follows what it says, so "Needs work" cannot be mistaken
   for "Strengths" at a glance. Anything unrecognised stays neutral rather
   than guessing. */
function toneFor(title) {
  const t = (title || "").toLowerCase();
  if (/strength|strong|steady|excel|doing well|ahead/.test(t))
    return { bg: "#ECFDF5", border: "#A7F3D0", text: "#047857", dot: "#10B981" };
  if (/needs work|weak|concern|struggl|behind|improve|coming along/.test(t))
    return { bg: "#FFFBEB", border: "#FDE68A", text: "#B45309", dot: "#F59E0B" };
  return { bg: "#F8FAFC", border: "#E2E8F0", text: "#334155", dot: "#94A3B8" };
}

/* ── Saving ───────────────────────────────────────────────────────────── */

function download(filename, body) {
  const blob = new Blob([body], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoked on the next tick: Safari has not finished reading the blob when
  // click() returns, and revoking immediately gives an empty file.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const slug = (s) => String(s || "report").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/* ── Panel ────────────────────────────────────────────────────────────── */

export default function AIInsightsPanel({ text, onClose, heading, subheading }) {
  // A page can show two panels at once — the class reading and a student's.
  // Each needs its own id so Print targets the one whose button was pressed.
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [saved, setSaved] = useState(false);
  const parsed = parseInsights(text);
  const when = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const title = heading || "AI Insights";

  const handlePrint = () => {
    const node = document.getElementById(uid);
    if (!node) return;
    node.classList.add("ai-print-target");
    // The class is removed after the dialog closes. afterprint does not fire
    // everywhere, so a timer backs it up — otherwise the page would stay in
    // print layout for the next print of anything else.
    const clean = () => node.classList.remove("ai-print-target");
    window.addEventListener("afterprint", clean, { once: true });
    setTimeout(clean, 3000);
    window.print();
  };

  const handleSave = () => {
    const header = [
      `# ${title}`,
      subheading ? `**${subheading}**` : null,
      `_Generated ${when}_`,
      "",
      "---",
      "",
    ].filter(Boolean).join("\n");
    // The original text verbatim under the header. Rebuilding it from the
    // parse would risk dropping a line the parser did not understand; the
    // saved file is the record, so it keeps everything.
    download(`${slug(title)}-${slug(subheading) || "insights"}.md`, `${header}${text || ""}\n`);
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
  };

  const btn = {
    fontSize: 12, fontWeight: 600, padding: "5px 11px", borderRadius: 8,
    background: "white", color: "#4F46E5", border: "1px solid rgba(99,102,241,0.25)", cursor: "pointer",
  };

  return (
    <div id={uid} className="rounded-2xl mt-4 overflow-hidden"
      style={{ background: "white", border: "1px solid rgba(99,102,241,0.18)", boxShadow: "0 1px 2px rgba(15,23,42,0.04)" }}>

      {/* Header */}
      <div className="flex items-start justify-between gap-3 px-5 py-4"
        style={{ background: "linear-gradient(135deg,#EEF2FF,#F5F3FF)", borderBottom: "1px solid rgba(99,102,241,0.14)" }}>
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-7 h-7 rounded-lg ai-gradient flex items-center justify-center shrink-0 mt-0.5">
            <svg className="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
            </svg>
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold leading-tight" style={{ color: "#3730A3" }}>{title}</p>
            <p className="text-[11px] mt-0.5 truncate" style={{ color: "#6366F1" }}>
              {subheading ? `${subheading} · ` : ""}{when}
            </p>
          </div>
        </div>
        {/* Hidden on paper: buttons on a printout are noise. */}
        <div className="flex items-center gap-1.5 shrink-0 ai-print-hide">
          <button type="button" onClick={handlePrint} style={btn}>Print</button>
          <button type="button" onClick={handleSave} style={btn}>{saved ? "Saved ✓" : "Save"}</button>
          {onClose && <button type="button" onClick={onClose} style={{ ...btn, color: "#64748B" }}>Close</button>}
        </div>
      </div>

      <div className="px-5 py-4 space-y-4">

        {/* Stats — "Overall: 0%" reads as a number, not as a sentence. */}
        {parsed.stats.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {parsed.stats.map((s, i) => (
              <div key={i} className="rounded-xl px-3.5 py-2" style={{ background: "#EEF2FF", minWidth: 110 }}>
                <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: "#6366F1" }}>{s.label}</p>
                <p className="text-base font-bold leading-tight mt-0.5" style={{ color: "#312E81" }}>{s.value}</p>
              </div>
            ))}
          </div>
        )}

        {parsed.lead.map((p, i) => (
          <p key={i} className="text-sm leading-relaxed" style={{ color: "#475569" }}>{p}</p>
        ))}

        {parsed.sections.map((sec, i) => {
          const tone = toneFor(sec.title);
          return (
            <div key={i} className="rounded-xl px-4 py-3"
              style={{ background: tone.bg, border: `1px solid ${tone.border}` }}>
              {sec.title && (
                <p className="text-[11px] font-bold uppercase tracking-wider mb-2" style={{ color: tone.text }}>
                  {sec.title}
                </p>
              )}
              <ul className="space-y-2">
                {sec.items.map((it, j) => (
                  <li key={j} className="flex gap-2.5">
                    <span className="rounded-full shrink-0 mt-[7px]"
                      style={{ width: 5, height: 5, background: tone.dot }} />
                    <span className="min-w-0">
                      <span className="block text-sm leading-relaxed" style={{ color: "#1E293B" }}>{it.text}</span>
                      {it.note && (
                        <span className="block text-[13px] leading-relaxed mt-0.5" style={{ color: "#64748B" }}>{it.note}</span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}

        {parsed.recommendation && (
          <div className="rounded-xl px-4 py-3" style={{ background: "#EEF2FF", borderLeft: "3px solid #6366F1", borderRadius: 0 }}>
            <p className="text-[11px] font-bold uppercase tracking-wider mb-1" style={{ color: "#4F46E5" }}>Recommendation</p>
            <p className="text-sm leading-relaxed" style={{ color: "#1E293B" }}>{parsed.recommendation}</p>
          </div>
        )}

        {/* The response had no structure the parser could use. Show it whole,
            exactly as before, rather than an empty panel. */}
        {!parsed.ok && parsed.lead.length === 0 && (
          <p className="text-sm leading-relaxed whitespace-pre-wrap" style={{ color: "#1E293B" }}>{text}</p>
        )}
      </div>

      <style jsx global>{`
        @media print {
          /* Print the panel whose Print button was pressed, nothing else.
             visibility rather than display: an ancestor set to display:none
             would take the panel with it. */
          body * { visibility: hidden !important; }
          .ai-print-target, .ai-print-target * { visibility: visible !important; }
          .ai-print-target {
            position: absolute !important;
            left: 0; top: 0; width: 100%;
            border: 0 !important; box-shadow: none !important; margin: 0 !important;
          }
          .ai-print-target .ai-print-hide { display: none !important; }
          /* Keep a section and its bullets on one page. */
          .ai-print-target li, .ai-print-target .rounded-xl { break-inside: avoid; }
        }
      `}</style>
    </div>
  );
}
