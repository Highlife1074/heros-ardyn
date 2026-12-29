// Carte des lieux découverts : se remplit au fil des parties, avec la position et le trajet du groupe.
import { S, fn, isWorldOwner } from "./core.js";
import { h, toast, errMsg, modal } from "./ui.js";
import { buildMap, GAZETTEER, MAP_W, MAP_H } from "./mapdata.js";

const NS = "http://www.w3.org/2000/svg";
const s = (tag, attrs = {}, ...kids) => { const el = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v); el.append(...kids.flat().filter((x) => x != null)); return el; };
const GLYPH = { capitale: "♜", ville: "◉", village: "⌂", nain: "⛰", tour: "♖", ruine: "∴", passage: "≍", foret: "♣", monts: "▲", region: "◈", marais: "≈", desert: "☼", ile: "◒", lieu: "◆" };
const KIND_FR = { capitale: "Capitale", ville: "Ville", village: "Village", nain: "Royaume nain", tour: "Forteresse ou abbaye", ruine: "Site ancien", passage: "Passage", foret: "Forêt", monts: "Collines", region: "Région", marais: "Marais", desert: "Désert", ile: "Îles", lieu: "Lieu découvert" };

// Relief : tracé à la main, seulement décoratif.
const SEA = "M-600 -600 H1600 V30 C1400 10 1200 40 1000 22 C900 40 850 10 760 26 C660 40 600 12 500 22 C400 34 320 8 196 0 C176 40 214 78 190 118 C160 156 188 196 160 236 C120 268 142 306 108 340 C82 372 104 404 84 436 C70 470 108 500 92 540 C74 584 112 622 100 660 C96 690 116 706 120 720 V1320 H-600 Z";
const RIVERS = ["M620 132 C590 170 540 190 512 222 C498 236 490 242 480 252 C452 280 420 262 398 262 C340 262 300 252 262 262 C222 272 180 258 146 262",
  "M392 70 C420 110 418 160 446 196 C458 220 470 232 480 252", "M716 372 C664 392 620 384 566 398 C520 410 492 446 440 452 C372 462 330 436 282 450 C238 462 196 462 150 446 C126 440 104 452 86 450"];
const PEAKS = [[330, 62], [356, 48], [382, 64], [480, 50], [506, 66], [530, 48], [596, 128], [624, 122], [650, 132], [690, 160], [716, 178], [738, 200], [752, 226], [762, 252], [764, 318], [774, 342], [812, 160], [838, 146], [866, 150], [892, 168], [910, 196], [884, 222],
  [204, 292], [218, 276], [240, 284], [268, 300], [520, 556], [546, 566], [574, 552], [560, 516], [640, 524], [664, 516], [686, 470]];
const WOODS = [[330, 170], [346, 190], [388, 160], [402, 182], [372, 202], [232, 188], [250, 172], [282, 186], [246, 226], [282, 222], [214, 212], [520, 82], [566, 78], [580, 98], [506, 100], [600, 262], [618, 290], [658, 256], [668, 290], [646, 304], [596, 286], [216, 334], [256, 336], [408, 596], [426, 612], [498, 612], [386, 100], [420, 94], [462, 84], [350, 100]];
const DUNES = [[372, 690], [404, 700], [470, 698], [500, 688], [170, 620], [220, 630], [240, 588], [168, 580]];
const REEDS = [[770, 550], [790, 590], [826, 582], [840, 556], [812, 540], [760, 580]];

const views = { small: { w: null }, big: { w: null } }; // chaque écran garde son cadrage
let editing = false;

export const mapState = () => buildMap({ ardyn: (S.world?.base || S.campaign?.setting) === "ardyn", entries: S.entries || [], mapPos: S.world?.setup?.mapPos || {}, scene: S.campaign?.state?.scene, trail: S.campaign?.state?.trail || [] });

function terrain() {
  const g = s("g");
  g.append(...RIVERS.map((d) => s("path", { d, class: "m-river" })), ...PEAKS.map(([x, y]) => s("path", { d: `M${x - 13} ${y + 9} L${x - 1} ${y - 11} L${x + 12} ${y + 9} M${x - 1} ${y - 11} L${x + 3} ${y - 1} L${x} ${y + 7}`, class: "m-peak" })),
    ...WOODS.map(([x, y]) => s("path", { d: `M${x} ${y + 7} V${y + 2} M${x - 6} ${y + 2} Q${x} ${y - 14} ${x + 6} ${y + 2} Z M${x + 9} ${y + 9} V${y + 5} M${x + 4} ${y + 5} Q${x + 9} ${y - 7} ${x + 14} ${y + 5} Z`, class: "m-wood" })),
    ...DUNES.map(([x, y]) => s("path", { d: `M${x - 14} ${y} Q${x - 4} ${y - 9} ${x + 4} ${y} M${x - 2} ${y + 6} Q${x + 7} ${y - 2} ${x + 15} ${y + 6}`, class: "m-line" })),
    ...REEDS.map(([x, y]) => s("path", { d: `M${x - 9} ${y} h18 M${x - 5} ${y - 1} v-8 M${x} ${y - 1} v-11 M${x + 5} ${y - 1} v-7`, class: "m-line" })), s("path", { d: "M752 300 L766 352 L772 404 L760 452", class: "m-wall" }));
  return g;
}

/** Panneau de la carte. `big` : écran de table. */
export function mapPanel({ big = false } = {}) {
  const ardyn = (S.world?.base || S.campaign?.setting) === "ardyn";
  const view = views[big ? "big" : "small"];
  if (!big && editing && !isWorldOwner()) editing = false;
  const box = h("div", { class: "map-box" + (big ? " big" : ""), role: "application", "aria-label": "Carte des lieux découverts" });
  const svg = s("svg", { preserveAspectRatio: "xMidYMid slice" });
  box.append(svg);
  let st = mapState(); let selected = null;
  const info = h("div", { class: "map-info" });
  // Nouvelle campagne ou groupe arrivé ailleurs : la carte se recentre.
  if (view.cid !== S.cid || view.here !== st.here?.key) Object.assign(view, { cid: S.cid, here: st.here?.key, w: null });

  const size = () => ({ W: box.clientWidth || 360, H: box.clientHeight || 420 });
  const clampView = () => {
    const { W, H } = size(); const maxW = Math.max(MAP_W, MAP_H * W / H);
    view.w = Math.max(150, Math.min(maxW, view.w)); const hh = view.w * H / W;
    const c = (v, span, max) => span >= max ? max / 2 : Math.max(span / 2, Math.min(max - span / 2, v));
    view.cx = c(view.cx, view.w, MAP_W); view.cy = c(view.cy, hh, MAP_H); return hh;
  };
  const zoom = (f, px, py) => { const { W, H } = size(); const k = view.w / W; const x = view.cx + ((px ?? W / 2) - W / 2) * k, y = view.cy + ((py ?? H / 2) - H / 2) * k;
    view.w *= f; clampView(); const k2 = view.w / W; view.cx = x - ((px ?? W / 2) - W / 2) * k2; view.cy = y - ((py ?? H / 2) - H / 2) * k2; draw(); };
  const center = (p, w) => { view.cx = p.x; view.cy = p.y; if (w) view.w = w; draw(); };

  const fogId = "fog" + (big ? "b" : ""); const base = s("g");
  if (ardyn) {
    base.append(s("path", { d: SEA, class: "m-sea" }));
    const faint = terrain(); faint.setAttribute("opacity", ".22"); base.append(faint);
  }
  const holes = s("mask", { id: fogId, maskUnits: "userSpaceOnUse", x: 0, y: 0, width: MAP_W, height: MAP_H });
  const grad = s("radialGradient", { id: fogId + "g" }, s("stop", { offset: ".45", "stop-color": "#fff" }), s("stop", { offset: "1", "stop-color": "#000" }));
  const lit = ardyn ? terrain() : s("g"); lit.setAttribute("mask", `url(#${fogId})`);
  const top = s("g");
  svg.append(s("defs", {}, grad, holes), s("rect", { x: -600, y: -600, width: MAP_W + 1200, height: MAP_H + 1200, class: "m-land" }), base, lit, top);

  function draw() {
    if (view.w == null) { view.w = (big || box.clientWidth > 700) ? MAP_W : 470; const p = st.here || st.places.find((x) => x.key === "handorf") || st.places[0]; if (p) { view.cx = p.x; view.cy = p.y; } }
    const hh = clampView(); const { W } = size(); const k = view.w / W; // 1 px écran = k unités
    svg.setAttribute("viewBox", `${view.cx - view.w / 2} ${view.cy - hh / 2} ${view.w} ${hh}`);
    holes.replaceChildren(...st.places.filter((p) => p.discovered).map((p) => s("circle", { cx: p.x, cy: p.y, r: 92, fill: `url(#${fogId}g)` })));
    const nodes = [];
    if (st.trail.length > 1) nodes.push(s("polyline", { points: st.trail.map((p) => `${p.x},${p.y}`).join(" "), class: "m-trail", "stroke-width": 2.5 * k, "stroke-dasharray": `${2 * k} ${6 * k}` }));
    const f = big ? 1.5 : 1; const taken = [];
    const hit = (b) => taken.some((t) => b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1]);
    // Les repères d'abord, puis les noms par ordre d'importance : un nom qui en recouvrirait un autre attend qu'on zoome.
    const rank = (p) => (p === st.here ? 0 : p === selected ? 1 : p.discovered ? 2 : 3) + (p.kind === "capitale" ? 0 : 0.5);
    const list = [...st.places].sort((a, b) => rank(a) - rank(b));
    for (const p of list) { const r = 9 * k * f; taken.push([p.x - r, p.y - r, p.x + r, p.y + r]); }
    for (const p of list) {
      const g = s("g", { class: `m-place ${p.discovered ? "on" : "rumeur"}${p === st.here ? " here" : ""}${p === selected ? " sel" : ""}`, "data-key": p.key });
      const r = 9 * k * f;
      if (p === st.here) g.append(s("circle", { cx: p.x, cy: p.y, r: r * 1.9, class: "m-pulse", "stroke-width": 2 * k }));
      g.append(s("circle", { cx: p.x, cy: p.y, r: 20 * k, fill: "transparent" }), s("circle", { cx: p.x, cy: p.y, r, class: "m-dot", "stroke-width": 1.5 * k }),
        s("text", { x: p.x, y: p.y + 4 * k * f, "font-size": 12 * k * f, class: "m-glyph" }, GLYPH[p.kind] || "◆"));
      const fs = (p.kind === "capitale" || p === st.here ? 15 : 13) * k * f; const w = p.name.length * fs * 0.52;
      for (const [dx, dy, anchor] of [[0, r + fs, "middle"], [0, -r - fs * 0.35, "middle"], [r + 4 * k, fs * 0.35, "start"], [-r - 4 * k, fs * 0.35, "end"]]) {
        const x0 = p.x + dx - (anchor === "middle" ? w / 2 : anchor === "end" ? w : 0), y0 = p.y + dy - fs * 0.85; const b = [x0, y0, x0 + w, y0 + fs * 1.1];
        if (hit(b) && p !== st.here) continue;
        taken.push(b); g.append(s("text", { x: p.x + dx, y: p.y + dy, "font-size": fs, "text-anchor": anchor, class: "m-name", "stroke-width": 3.5 * k * f }, p.name)); break;
      }
      nodes.push(g);
    }
    top.replaceChildren(...nodes.reverse());
  }

  function select(p) {
    selected = p; draw();
    info.replaceChildren(...(p ? [h("b", {}, p.name), h("span", { class: "small muted" }, ` · ${KIND_FR[p.kind] || "Lieu"}${p === st.here ? " · vous êtes ici" : p.discovered ? "" : " · connu de réputation"}`), h("div", { class: "small" }, p.summary || (p.discovered ? "Les héros y sont passés." : "Vous n'y êtes jamais allés. Pour en savoir plus, il faudra s'y rendre."))] : hint()));
  }
  const hint = () => {
    const n = st.places.filter((p) => p.discovered).length;
    return [h("div", { class: "small muted" }, editing ? "Fais glisser chaque lieu à sa vraie place. C'est enregistré aussitôt, pour toute la table." : n ? `${n} lieu${n > 1 ? "x" : ""} découvert${n > 1 ? "s" : ""}. Touche un lieu pour lire ce que vous en savez.` : "Rien de découvert pour l'instant : la carte se remplira avec l'aventure.")];
  };

  // Gestes : glisser pour se déplacer, pincer ou molette pour zoomer, toucher pour lire.
  const ptr = new Map(); let start = null, dragPlace = null, pinch = 0;
  const local = (e) => { const r = box.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  svg.addEventListener("pointerdown", (e) => {
    svg.setPointerCapture(e.pointerId); ptr.set(e.pointerId, local(e));
    if (ptr.size === 1) { const key = e.target.closest?.(".m-place")?.dataset.key; start = { p: local(e), cx: view.cx, cy: view.cy, key, moved: false }; dragPlace = editing && key ? st.places.find((p) => p.key === key) : null; }
    else { const [a, b] = [...ptr.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); if (start) start.moved = true; dragPlace = null; }
  });
  svg.addEventListener("pointermove", (e) => {
    if (!ptr.has(e.pointerId)) return; const l = local(e); ptr.set(e.pointerId, l);
    if (ptr.size >= 2) { const [a, b] = [...ptr.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch && d) zoom(pinch / d, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); pinch = d; return; }
    const k = view.w / size().W; const dx = (l[0] - start.p[0]) * k, dy = (l[1] - start.p[1]) * k;
    if (Math.hypot(dx, dy) > 6 * k) start.moved = true; if (!start.moved) return;
    if (dragPlace) { const { W, H } = size(); dragPlace.x = view.cx + (l[0] - W / 2) * k; dragPlace.y = view.cy + (l[1] - H / 2) * k; } else { view.cx = start.cx - dx; view.cy = start.cy - dy; }
    draw();
  });
  const up = (e) => {
    const was = ptr.size; ptr.delete(e.pointerId); pinch = 0;
    if (was > 1) { const rest = [...ptr.values()][0]; start = { p: rest, cx: view.cx, cy: view.cy, moved: true }; return; }
    if (start?.moved && dragPlace) savePos(dragPlace); else if (start && !start.moved) select(st.places.find((p) => p.key === start.key) || null);
    dragPlace = null; start = null;
  };
  svg.addEventListener("pointerup", up); svg.addEventListener("pointercancel", up);
  svg.addEventListener("wheel", (e) => { e.preventDefault(); const [x, y] = local(e); zoom(e.deltaY > 0 ? 1.15 : 0.87, x, y); }, { passive: false });

  async function savePos(p) {
    const x = Math.round(Math.max(0, Math.min(MAP_W, p.x))), y = Math.round(Math.max(0, Math.min(MAP_H, p.y)));
    try {
      if (p.own) await fn("editWorldEntry", { worldId: S.world.id, entryId: p.entryId, patch: { map: { x, y } } });
      else await fn("updateWorld", { worldId: S.world.id, setup: { mapPos: { ...(S.world.setup?.mapPos || {}), [p.key]: { x, y } } } });
    } catch (e) { toast(errMsg(e), "error"); }
  }

  const zoomBtns = h("div", { class: "map-zoom" }, h("button", { class: "btn", "aria-label": "Zoomer", onclick: () => zoom(0.7) }, "+"), h("button", { class: "btn", "aria-label": "Dézoomer", onclick: () => zoom(1.43) }, "−"),
    st.here ? h("button", { class: "btn", "aria-label": "Revenir au groupe", title: "Revenir au groupe", onclick: () => center(st.here, 420) }, "⚑") : null);
  box.append(zoomBtns);
  info.replaceChildren(...hint());

  const wrap = h("div", { class: "stack map-panel" }, box, info);
  if (!big && isWorldOwner()) {
    const redraw = () => { wrap.replaceWith(mapPanel()); };
    const missing = st.toPlace;
    wrap.append(h("div", { class: "row" }, h("button", { class: "btn small", "aria-pressed": String(editing), onclick: () => { editing = !editing; redraw(); } }, editing ? "✓ Terminé" : "Placer les lieux"),
      editing && missing.length ? h("button", { class: "btn small", onclick: async () => {
        const v = await modal("Lieux sans position", h("p", { class: "small muted" }, "Touche un lieu pour le poser au centre de la carte, puis fais-le glisser. Il n'apparaîtra aux joueurs qu'une fois découvert."), [{ label: "Annuler", value: null }, ...missing.map((p) => ({ label: p.name, class: "btn", value: p.key }))]);
        const p = missing.find((q) => q.key === v); if (p) { await savePos(Object.assign(p, { x: view.cx, y: view.cy })); toast(p.discovered ? `${p.name} est sur la carte.` : `${p.name} est placé ; il apparaîtra quand les héros le découvriront.`); }
      } }, `À placer (${missing.length})`) : null));
    // En mode placement, l'hôte voit aussi les lieux de la bible pas encore découverts, pour les ajuster.
    if (editing && ardyn) { const pos = S.world?.setup?.mapPos || {}; for (const g of GAZETTEER) { const q = { ...g, ...(pos[g.key] || {}), discovered: false }; if (q.x != null && !st.places.some((p) => p.key === g.key)) st.places.push(q); } }
  }
  const ro = new ResizeObserver(() => { if (box.isConnected) draw(); }); ro.observe(box);
  return wrap;
}
