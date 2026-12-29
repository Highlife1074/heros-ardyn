// Carte d'Ardyn : lieux, positions et rapprochement des noms (logique pure, sans interface).
// Les positions sont une interprétation des indications de la bible ; l'hôte peut les corriger
// depuis la carte (« Placer les lieux »), ses corrections sont gardées dans worlds/{wid}.setup.mapPos.
export const MAP_W = 1000, MAP_H = 720;

// known: true = tout le monde en a entendu parler (résumé public du monde). Les autres n'apparaissent qu'une fois découverts.
// x/y absents : la bible ne dit pas où c'est ; à placer par l'hôte.
export const GAZETTEER = [
  { key: "jorgland", name: "Jorgland", kind: "region", x: 430, y: 62, known: true },
  { key: "foret-maudite", name: "Forêt Maudite", kind: "foret", x: 545, y: 92 },
  { key: "collines-brumeuses", name: "Collines Brumeuses", kind: "monts", x: 690, y: 92 },
  { key: "collines-bleues", name: "Collines Bleues", kind: "nain", x: 612, y: 158, known: true },
  { key: "kalebor", name: "Kalebor", kind: "ville", x: 556, y: 196 },
  { key: "edibor", name: "Edibor", kind: "ville", x: 668, y: 200 },
  { key: "belm", name: "Bois de Belm", alias: ["Belm"], kind: "foret", x: 368, y: 178, known: true },
  { key: "qaalish", name: "Qaalish", kind: "foret", x: 262, y: 206, known: true },
  { key: "handorf", name: "Handorf", kind: "capitale", x: 480, y: 246, known: true },
  { key: "valerm", name: "Valerm", kind: "region", x: 498, y: 334, known: true },
  { key: "moncalm", name: "Moncalm", kind: "foret", x: 636, y: 272, known: true },
  { key: "huag", name: "Col de Huag", alias: ["Huag"], kind: "passage", x: 738, y: 290 },
  { key: "mur-ost", name: "Grand Mur d'Ost", alias: ["Mur d'Ost"], kind: "ruine", x: 770, y: 372 },
  { key: "eren", name: "Val d'Eren", alias: ["Eren"], kind: "region", x: 372, y: 300 },
  { key: "belion", name: "Belion", kind: "ville", x: 350, y: 352, known: true },
  { key: "helgen", name: "Helgen", alias: ["Terres de l'Est"], kind: "capitale", x: 868, y: 326, known: true },
  { key: "hardyll", name: "Hardyll", kind: "nain", x: 856, y: 196, known: true },
  { key: "bethel", name: "Le Bethel", alias: ["Bethel"], kind: "ville", x: 852, y: 440, known: true },
  { key: "elenesti", name: "Enclave des Elenesti", alias: ["Elenesti", "Source Argentée"], kind: "foret", x: 236, y: 318, known: true },
  { key: "istar", name: "Istar", kind: "capitale", x: 152, y: 392, known: true },
  { key: "moujat", name: "Moujat", kind: "tour", x: 214, y: 430 },
  { key: "idaris", name: "Idaris", alias: ["La Blanche"], kind: "capitale", x: 440, y: 424, known: true },
  { key: "benemor", name: "Benemor", kind: "region", x: 606, y: 486, known: true },
  { key: "dungold", name: "Dungold", alias: ["Pierre Noire"], kind: "ruine", x: 700, y: 420, known: true },
  { key: "voghard", name: "Voghard", kind: "village", x: 372, y: 508 },
  { key: "bezhou", name: "Bezhou", kind: "ruine", x: 262, y: 560 },
  { key: "terres-arides", name: "Terres Arides", kind: "region", x: 196, y: 604 },
  { key: "cendrelire", name: "Abbaye de Cendrelire", alias: ["Cendrelire"], kind: "tour", x: 470, y: 580 },
  { key: "marais-mort", name: "Marais de la Mort", kind: "marais", x: 800, y: 566 },
  { key: "saabed", name: "Saabed", kind: "desert", x: 430, y: 676 },
  { key: "aodh", name: "Îles Aodh", alias: ["Îles des Brumes", "Aodh"], kind: "ile", x: 48, y: 250 },
  { key: "kerveld", name: "Bastille de Kerveld", alias: ["Kerveld"], kind: "tour" },
  { key: "selvanari", name: "Royaume des Selvanari", alias: ["Selvanari"], kind: "foret" },
];

export const norm = (s) => ` ${String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim()} `;
export const slug = (s) => norm(s).trim().replace(/ /g, "-").slice(0, 60);
const hash = (s) => { let x = 7; for (const c of String(s)) x = (x * 31 + c.charCodeAt(0)) >>> 0; return x; };
const DIRS = { N: [0, -1], S: [0, 1], E: [1, 0], O: [-1, 0], NE: [0.7, -0.7], NO: [-0.7, -0.7], SE: [0.7, 0.7], SO: [-0.7, 0.7] };
export const DIRECTIONS = Object.keys(DIRS);

/** Le lieu dont le nom apparaît dans le texte (le nom le plus long gagne). */
export function findPlace(text, places) {
  const t = norm(text); if (!t.trim()) return null;
  let best = null, len = 0;
  for (const p of places) for (const n of [p.name, ...(p.alias || [])]) {
    const k = norm(n).replace(/^ (le|la|les|l) /, " ");
    if (k.trim().length > 2 && t.includes(k) && k.length > len) { best = p; len = k.length; }
  }
  return best;
}

/**
 * Tous les lieux à dessiner. `entries` : éléments du monde ; seuls ceux du carnet des héros (revealed) comptent.
 * Renvoie { places: [{ key, name, kind, x, y, discovered, known, summary, entryId }], unplaced, here, trail }.
 */
export function buildMap({ ardyn = true, entries = [], mapPos = {}, scene = null, trail = [] }) {
  const places = ardyn ? GAZETTEER.map((g) => ({ ...g, ...(mapPos[g.key] || {}), discovered: false })) : [];
  const revealed = entries.filter((e) => e.revealed && e.category === "lieu");
  const custom = [];
  for (const e of revealed) {
    const exact = places.find((p) => [p.name, ...(p.alias || [])].some((n) => norm(n) === norm(e.name)));
    if (exact) { exact.discovered = true; exact.summary = e.known || e.summary; exact.entryId = e.id; continue; }
    custom.push({ key: "e-" + (e.id || slug(e.name)), name: e.name, kind: "lieu", discovered: true, summary: e.known || e.summary, entryId: e.id, own: true, near: e.near, dir: e.dir, ...(e.map || {}) });
  }
  // Lieux inventés en jeu : placés près du lieu indiqué par le MJ, ou cité dans leur description.
  const settle = (p) => {
    const anchors = [...places, ...custom].filter((q) => q !== p && q.x != null);
    const a = findPlace(p.near, anchors) || findPlace(p.summary, anchors);
    if (!a) return false;
    const h = hash(p.name); const ang = (h % 360) * Math.PI / 180;
    const [dx, dy] = DIRS[p.dir] || [Math.cos(ang), Math.sin(ang)];
    let r = 34 + (h % 18);
    for (let i = 0; i < 6; i++, r += 14) { // évite de se poser sur un autre lieu
      p.x = Math.round(a.x + dx * r); p.y = Math.round(a.y + dy * r);
      if (![...places, ...custom].some((q) => q !== p && q.x != null && Math.hypot(q.x - p.x, q.y - p.y) < 24)) break;
    }
    p.x = Math.max(20, Math.min(MAP_W - 20, p.x)); p.y = Math.max(20, Math.min(MAP_H - 20, p.y));
    return true;
  };
  for (let pass = 0; pass < 3; pass++) for (const p of custom) if (p.x == null) settle(p);
  if (!ardyn) { // monde sans carte : disposition en spirale
    custom.filter((p) => p.x == null).forEach((p, i) => { const a = i * 2.4, r = 70 * Math.sqrt(i); p.x = Math.round(MAP_W / 2 + Math.cos(a) * r); p.y = Math.round(MAP_H / 2 + Math.sin(a) * r); });
  }
  const all = [...places, ...custom];
  const spot = (s) => s && (findPlace(s.title, all.filter((p) => p.own)) || findPlace(s.location, all) || findPlace(s.title, all) || findPlace(s.near, all));
  const steps = [];
  for (const s of trail || []) { const p = spot(s); if (p && p.x != null && steps[steps.length - 1] !== p) { p.discovered = true; steps.push(p); } }
  const here = spot(scene);
  if (here) { here.discovered = true; if (here.x != null && steps[steps.length - 1] !== here) steps.push(here); }
  const show = all.filter((p) => p.x != null && (p.discovered || p.known));
  return { places: show, here: here?.x != null ? here : null, trail: steps, unplaced: custom.filter((p) => p.x == null), toPlace: all.filter((p) => p.x == null) };
}
