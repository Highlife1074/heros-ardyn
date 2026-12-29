// Plan de combat à l'écran : jetons, cases atteignables, déplacement du héros dont c'est le tour.
import { S, fn, myChar, isHost } from "./core.js";
import { h, toast, busy, errMsg } from "./ui.js";
import { derive } from "./engine.js";
import { BW, BH, ensureBoard, terrainAt, TERRAIN_FR, reachable, speedCells, guessArena, dist, metres, isDown } from "./board.js";

const ICON = { T: "🌲", R: "🪨", t: "🪵", F: "🔥" };
let open = true; let pending = false;

/** Élément réutilisable : update() redessine sans recréer les jetons, pour animer les déplacements. */
export function boardView({ readOnly = false } = {}) {
  const grid = h("div", { class: "board", role: "group", "aria-label": "Plan de combat" });
  const cells = []; const layer = h("div", { class: "tokens" }); const toks = new Map();
  for (let y = 0; y < BH; y++) for (let x = 0; x < BW; x++) { const c = h("button", { class: "cell", tabindex: -1 }); c.onclick = () => tapCell(x, y); cells.push(c); grid.append(c); }
  grid.append(layer);
  const caption = h("div", { class: "board-cap small" });
  const undo = h("button", { class: "btn small" }, "↩ Annuler"); undo.onclick = busy(undo, () => act({ reset: true }));
  const fold = h("button", { class: "btn small ghost", onclick: () => { open = !open; update(); } });
  const bar = h("div", { class: "board-bar" }, caption, undo, readOnly ? null : fold);
  const el = h("div", { class: "board-wrap hidden" }, bar, grid);
  let cb = null, reach = new Map(), mine = null;

  async function act(data) { if (pending) return; pending = true; try { await fn("moveHero", { campaignId: S.cid, ...data }); } catch (e) { toast(errMsg(e), "error"); } finally { pending = false; } }
  function tapCell(x, y) {
    if (readOnly || !cb) return;
    if (reach.has(`${x},${y}`)) return act({ x, y });
    const t = terrainAt(cb.board, x, y);
    if (mine) toast(TERRAIN_FR[t] && "#TRF".includes(t) ? `Passage bloqué : ${TERRAIN_FR[t]}.` : "Trop loin pour ce tour.");
  }
  function tapToken(o) {
    const me = cb.order.find((q) => q.characterId && q.characterId === myChar()?.id); const ch = o.characterId ? S.chars[o.characterId] : null;
    const state = ch ? `${ch.hp.current}/${ch.hp.max} PV` : o.status || "";
    toast(`${o.name}${state ? " · " + state : ""}${me && me.id !== o.id && me.x != null ? ` · ${dist(me, o) <= 1 ? "au contact" : "à " + metres(dist(me, o))} de toi` : ""}`);
  }

  function update() {
    const src = S.campaign?.state?.combat; const st = S.campaign?.state || {};
    el.classList.toggle("hidden", !src?.active); if (!src?.active) { cb = null; return; }
    cb = ensureBoard(JSON.parse(JSON.stringify(src)), guessArena(st.scene));
    const cur = cb.order[cb.turn || 0]; const ready = cb.order.every((o) => o.init != null);
    const ch = cur?.characterId ? S.chars[cur.characterId] : null; const me = myChar();
    const gmBusy = (st.gmBusy && Date.now() - (st.gmBusySince || 0) < 120e3) || st.gmWaiting;
    mine = !readOnly && ready && ch && !gmBusy && (me?.id === ch.id || isHost()) ? cur : null;
    const left = mine ? Math.max(0, ((ch.hp?.current || 0) <= 0 ? 0 : speedCells(derive(S.rules, ch).speed, ch.conditions)) - (cb.moved || 0)) : 0;
    reach = mine ? reachable(cb, cur.id, left) : new Map();
    grid.dataset.arena = cb.board.arena;
    cells.forEach((c, i) => { const x = i % BW, y = Math.floor(i / BW); const t = terrainAt(cb.board, x, y); const on = reach.has(`${x},${y}`);
      const k = `cell${t === "#" ? " wall" : t === "~" ? " water" : ""}${on ? " reach" : ""}`; if (c.className !== k) c.className = k;
      const ic = ICON[t] || ""; if (c.textContent !== ic) c.textContent = ic; c.setAttribute("aria-label", on ? `Aller colonne ${x + 1}, ligne ${y + 1}` : TERRAIN_FR[t] || "case"); c.tabIndex = on ? 0 : -1; });
    const seen = new Set();
    for (const o of cb.order) {
      if (o.x == null) continue; seen.add(o.id); let t = toks.get(o.id); const c = o.characterId ? S.chars[o.characterId] : null;
      if (!t) { t = h("button", {}); toks.set(o.id, t); layer.append(t); }
      t.onclick = () => tapToken(o);
      t.className = `tok ${o.kind === "pc" ? "pc" : o.ally ? "ally" : "npc"}${o === cur && ready ? " current" : ""}${isDown(o) || (c && (c.alive === false || c.hp.current <= 0)) ? " down" : ""}`;
      t.style.left = `${(o.x / BW) * 100}%`; t.style.top = `${(o.y / BH) * 100}%`;
      t.setAttribute("aria-label", o.name);
      t.replaceChildren(h("span", { class: "face" }, c?.portrait || o.icon || (o.kind === "pc" ? "🛡️" : "👹")), o.tag ? h("span", { class: "tag" }, o.tag) : null,
        c ? h("i", { style: { width: `${Math.max(0, Math.min(100, (c.hp.current / c.hp.max) * 100))}%` } }) : null);
    }
    for (const [id, t] of toks) if (!seen.has(id)) { t.remove(); toks.delete(id); }
    grid.classList.toggle("hidden", !open && !readOnly); fold.textContent = open ? "Masquer" : "Afficher le plan";
    undo.classList.toggle("hidden", !(mine && cb.from));
    const own = mine && me?.id === ch?.id;
    caption.textContent = !ready ? "Lancez l'initiative." : mine ? (reach.size ? `${own ? "Touche une case verte pour bouger" : `Tu peux déplacer ${ch.name}`} (${metres(left)} restants)` : left ? "Aucune case libre autour." : "Déplacement terminé.") : readOnly ? "" : ch ? `${ch.name} joue.` : "Les adversaires jouent.";
  }
  return { el, update };
}
