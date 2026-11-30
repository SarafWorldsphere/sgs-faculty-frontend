/**
 * Date helpers for form inputs.
 *
 * `todayISO()` is "today" in the user's own timezone, as ISO yyyy-mm-dd —
 * which is what DateField stores and what the APIs take. Don't use
 * `new Date().toISOString().slice(0, 10)` for this: that is UTC, and in India
 * it is still yesterday until 05:30 IST.
 *
 * The implementation lives in the component rather than here. DateField has
 * to stay self-contained so it can move into the shared kit and be used by
 * admin, student and parent — a component in a package cannot import an
 * app's lib folder. Re-exporting keeps one implementation at runtime and
 * leaves every existing `@/lib/dates` import working.
 */

export { todayISO } from "@/components/ui/DateField";
