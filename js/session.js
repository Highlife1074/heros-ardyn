// Découpe le journal en séances (logique pure).
export const SESSION_GAP = 3 * 3600e3;
const played = (e) => ["gm", "player", "roll", "chapter"].includes(e.type);
/** Entrées de la dernière séance : tout ce qui précède sans interruption de plus de 3 h. Journal du plus ancien au plus récent. */
export function lastSession(log) {
  let end = log.length - 1; while (end >= 0 && !played(log[end])) end--;
  if (end < 0 || !log.some((e) => e.type === "gm")) return [];
  let i = end, prev = log[end].tms;
  while (i > 0) { const e = log[i - 1]; if (played(e)) { if (prev - e.tms > SESSION_GAP) break; prev = e.tms; } i--; }
  return log.slice(i, end + 1);
}
/** Faut-il proposer « Précédemment… » ? Oui si la dernière action remonte à plus de 3 h. */
export function sessionPaused(log, now = Date.now()) { const s = lastSession(log); return s.length > 0 && now - s[s.length - 1].tms > SESSION_GAP; }
