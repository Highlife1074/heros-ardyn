// Plan de combat (logique pure) : 12 × 8 cases de 1,5 m, partagée par l'écran et la logique de jeu.
export const BW = 12, BH = 8, CELL_M = 1.5;
const M = (rows) => rows; // plans dessinés : # mur, T arbre, R rocher, ~ eau (coûte double), t table/obstacle bas (coûte double), F feu
const PLANS = {
  foret:   M(["T..T....T..T", "............", ".....T......", "...T....R...", "......T.....", "....R....T..", "............", "T...T...T..T"]),
  route:   M(["T.T....T..TT", ".......R....", "............", "............", "............", "............", "....R.......", "TT..T....T.T"]),
  taverne: M(["############", "#....t....##", "#.....t....#", "#...........", "#....F......", "#.....t....#", "#....t.....#", "############"]),
  rue:     M(["####..######", "............", ".....t......", "............", "............", "......t.....", "............", "######..####"]),
  grotte:  M(["###..R...###", "#..........#", "....R.......", "......~~....", ".....~~.....", "......R.....", "#..........#", "##...R...###"]),
  donjon:  M(["############", "#...........", "#....#......", "............", "............", "......#....#", "...........#", "############"]),
  ruines:  M([".##....##...", "............", "....#..#....", "............", ".....R......", "....#.......", "............", "..##...##..."]),
  plaine:  M(["............", ".....R......", "............", "............", "......T.....", "............", "....R.......", "............"]),
  navire:  M(["~~~~~~~~~~~~", "#..........#", "#....t.....#", "............", "......#.....", "#....t.....#", "#..........#", "~~~~~~~~~~~~"]),
  marais:  M(["T..~~...~..T", "......~.....", "...~........", "......T~....", ".....~~.....", "...R....~...", "............", "~..T..~~...T"]),
  camp:    M(["T....T....T.", "............", "....t..t....", "............", ".....F......", "....t..t....", "............", ".T....T...T."]),
};
export const ARENAS = Object.keys(PLANS);
export const TERRAIN_FR = { "#": "mur", T: "arbre", R: "rocher", "~": "eau", t: "obstacle bas", F: "feu" };
const BLOCK = new Set(["#", "T", "R", "F"]);

/** Devine le plan à partir de la scène si le MJ ne l'a pas précisé. */
export function guessArena(scene = {}) {
  const s = `${scene.title || ""} ${scene.location || ""} ${scene.ambiance || ""}`.toLowerCase();
  for (const [re, a] of [[/tavern|auberge|salle/, "taverne"], [/navire|bateau|nef|\bpont du\b/, "navire"], [/grotte|caverne|mine/, "grotte"], [/donjon|crypte|souterrain|cachot|tour/, "donjon"], [/ruine|temple/, "ruines"],
    [/marais|marécage/, "marais"], [/camp|bivouac|feu/, "camp"], [/rue|ville|marché|ruelle/, "rue"], [/route|chemin|piste/, "route"], [/for[eê]t|bois/, "foret"]]) if (re.test(s)) return a;
  return "plaine";
}

export const terrainAt = (board, x, y) => (PLANS[board?.arena] || PLANS.plaine)[y]?.[x] ?? "#";
export const inside = (x, y) => Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < BW && y < BH;
export const isDown = (o) => /Vaincu/.test(o.status || "") || !!o.gone;
export const occupant = (order, x, y, except) => order.find((o) => o.id !== except && o.x === x && o.y === y && !isDown(o));
/** Distance en cases (les diagonales comptent pour 1, comme dans la règle de base). */
export const dist = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
export const metres = (d) => `${String(d * CELL_M).replace(".", ",")} m`;
const side = (o) => (o.kind === "pc" || o.ally ? "h" : "e");

const free = (cb, x, y, except) => inside(x, y) && !BLOCK.has(terrainAt(cb.board, x, y)) && !occupant(cb.order, x, y, except);
function nearestFree(cb, x, y, id) {
  for (let r = 0; r < BW; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++)
    if (Math.max(Math.abs(dx), Math.abs(dy)) === r && free(cb, x + dx, y + dy, id)) return { x: x + dx, y: y + dy };
  return null;
}
const ROWS = [3, 4, 2, 5, 1, 6, 0, 7];
/** Place sur le plan tous ceux qui n'y sont pas encore : héros et alliés à gauche, adversaires à droite. */
export function ensureBoard(cb, arena) {
  if (!cb?.active) return cb;
  if (!cb.board || !PLANS[cb.board.arena]) cb.board = { arena: PLANS[arena] ? arena : "plaine" };
  const n = { h: cb.order.filter((o) => side(o) === "h" && o.x != null).length, e: cb.order.filter((o) => side(o) === "e" && o.x != null).length };
  for (const o of cb.order) {
    if (o.x != null) continue;
    const s = side(o); const i = n[s]++;
    const col = s === "h" ? 3 - Math.floor(i / 4) : 8 + Math.floor(i / 4);
    const p = nearestFree(cb, Math.max(0, Math.min(BW - 1, col)), ROWS[(i % 4)], o.id);
    if (p) { o.x = p.x; o.y = p.y; }
  }
  // Repère court sur les jetons : G1, G2, C…
  for (const o of cb.order) if (o.kind !== "pc" && !o.tag) {
    const m = String(o.name).match(/^(.*?)\s*(\d+)?$/); const base = m[1].replace(/^(le|la|les|l'|un|une)\s+/i, "");
    o.tag = (base[0] || "?").toUpperCase() + (m[2] || "");
    if (cb.order.some((q) => q !== o && q.tag === o.tag)) o.tag = base.slice(0, 2) + (m[2] || "");
  }
  return cb;
}

/** Cases atteignables avec `budget` cases de déplacement : Map "x,y" → coût. On traverse ses alliés, pas ses ennemis. */
export function reachable(cb, id, budget) {
  const me = cb.order.find((o) => o.id === id); const cost = new Map();
  if (!me || me.x == null) return cost;
  const best = new Map([[`${me.x},${me.y}`, 0]]); const queue = [[me.x, me.y, 0]];
  while (queue.length) {
    queue.sort((a, b) => a[2] - b[2]); const [x, y, c] = queue.shift();
    if (c > best.get(`${x},${y}`)) continue;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue; const nx = x + dx, ny = y + dy; const k = `${nx},${ny}`;
      if (!inside(nx, ny)) continue; const t = terrainAt(cb.board, nx, ny); if (BLOCK.has(t)) continue;
      const who = occupant(cb.order, nx, ny, id); if (who && side(who) !== side(me)) continue;
      const nc = c + (t === "~" || t === "t" ? 2 : 1); if (nc > budget || nc >= (best.get(k) ?? 99)) continue;
      best.set(k, nc); queue.push([nx, ny, nc]); if (!who) cost.set(k, nc);
    }
  }
  return cost;
}

/** Avance vers une cible et s'arrête à `stop` cases d'elle. Renvoie { moved, dist }. */
export function moveToward(cb, id, targetId, budget, stop = 1) {
  const me = cb.order.find((o) => o.id === id), to = cb.order.find((o) => o.id === targetId);
  if (!me || !to || me.x == null || to.x == null) return { moved: 0, dist: 0 };
  const d0 = dist(me, to); if (d0 <= stop) return { moved: 0, dist: d0 };
  let pick = null;
  for (const [k, c] of reachable(cb, id, budget)) {
    const [x, y] = k.split(",").map(Number); const d = dist({ x, y }, to);
    const score = Math.max(d, stop) * 100 + c;
    if (!pick || score < pick.score) pick = { x, y, c, d, score };
  }
  if (!pick || pick.d >= d0) return { moved: 0, dist: d0 };
  me.x = pick.x; me.y = pick.y;
  return { moved: pick.c, dist: pick.d };
}
export function moveAway(cb, id, budget) {
  const me = cb.order.find((o) => o.id === id); const foes = cb.order.filter((o) => side(o) !== side(me) && !isDown(o) && o.x != null);
  let pick = null; const gap = (p) => Math.min(...foes.map((f) => dist(p, f)), 99);
  for (const [k, c] of reachable(cb, id, budget)) { const [x, y] = k.split(",").map(Number); const g = gap({ x, y }); if (!pick || g > pick.g) pick = { x, y, c, g }; }
  if (pick && pick.g > gap(me)) { me.x = pick.x; me.y = pick.y; return pick.c; } return 0;
}

/** Vitesse en cases, 0 si l'état empêche de bouger. Accepte 30 (pieds) ou « 30 ft. ». */
const STUCK = /grappled|restrained|paralyzed|petrified|stunned|unconscious|incapacitated|agripp|entrav|paralys|pétrifi|étourdi|inconscient|neutralis/i;
export function speedCells(speed, conditions = []) {
  if ((conditions || []).some((c) => STUCK.test(c))) return 0;
  const v = parseInt(typeof speed === "object" ? speed?.walk : speed, 10); return Math.floor((Number.isFinite(v) ? v : 30) / 5);
}

/** Résumé des distances pour le MJ. */
export function describeBoard(cb) {
  const live = cb.order.filter((o) => o.x != null && !isDown(o));
  const heroes = live.filter((o) => side(o) === "h"), foes = live.filter((o) => side(o) === "e");
  return heroes.map((p) => `- ${p.name} : ${foes.map((f) => { const d = dist(p, f); return `${f.name} ${d <= 1 ? "au contact" : "à " + metres(d)}`; }).join(", ") || "aucun adversaire"}`).join("\n");
}
export const TYPE_ICON = { beast: "🐺", undead: "💀", dragon: "🐉", humanoid: "🗡️", giant: "🪓", fiend: "😈", elemental: "🔥", plant: "🌿", ooze: "🟢", construct: "🗿", monstrosity: "🕷️", fey: "👺", aberration: "👁️", celestial: "✨" };
