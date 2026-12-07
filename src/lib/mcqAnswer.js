/**
 * Which option of an MCQ is correct, and the explanation if there is one.
 *
 * School papers send `answer_index`. Competitive papers send only
 * `answer: "1206 — Following the defeat ..."` (option text, an em dash, then
 * why), so without this no option was ticked and the answer never showed.
 * Also accepts a bare letter ("B", "B)", "(b)").
 */

const norm = (s) => String(s ?? "").trim().toLowerCase().replace(/\s+/g, " ");
const optText = (o) => (typeof o === "string" ? o : o?.text ?? "");

export function mcqAnswer(q) {
  const options = q?.options ?? [];
  const raw = q?.answer == null ? "" : String(q.answer).trim();
  const [head, ...rest] = raw.split(/\s+[—–]\s+/);
  const explanation = rest.join(" — ").trim();

  if (Number.isInteger(q?.answer_index)) return { index: q.answer_index, explanation };
  if (!raw || !options.length) return { index: null, explanation };

  const h = norm(head);
  let index = options.findIndex((o) => norm(optText(o)) === h);

  if (index < 0) {
    const letter = h.match(/^\(?([a-z])\)?\.?$/) || h.match(/^\(?([a-z])[).]\s/);
    if (letter) {
      const i = letter[1].charCodeAt(0) - 97;
      if (i < options.length) index = i;
    }
  }
  if (index < 0) {
    // Answer text that starts with the option, e.g. no dash before the reason.
    const full = norm(raw);
    index = options.findIndex((o) => {
      const t = norm(optText(o));
      return t && full.startsWith(t);
    });
  }
  return { index: index >= 0 ? index : null, explanation };
}
