import { initializeApp } from "../vendor/firebase/firebase-app.js";
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "../vendor/firebase/firebase-app-check.js";
import { getAuth } from "../vendor/firebase/firebase-auth.js";
import {
  initializeFirestore, doc, collection, onSnapshot, query, orderBy, limit, addDoc, serverTimestamp, updateDoc, where,
  getDoc, getDocs, setDoc, deleteDoc, runTransaction, increment, arrayUnion, arrayRemove, deleteField,
} from "../vendor/firebase/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

const url = (p) => new URL(p, import.meta.url).href;

if (!firebaseConfig.apiKey) {
  document.getElementById("app").innerHTML = '<main class="wrap"><h2>Configuration Firebase manquante</h2><p>Colle la configuration de ton projet Firebase dans le fichier <b>js/firebase-config.js</b> du dépôt GitHub (Console Firebase → ⚙️ Paramètres du projet → Vos applications → Configuration).</p></main>';
  throw new Error("Configuration Firebase absente");
}
export const fbApp = initializeApp(firebaseConfig);
// App Check (reCAPTCHA Enterprise) : prouve à Firebase AI Logic que les requêtes viennent bien de l'appli.
// En local, un jeton de debug s'affiche dans la console : à enregistrer dans Console Firebase → App Check → Gérer les jetons de débogage.
if (["localhost", "127.0.0.1"].includes(location.hostname)) self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
initializeAppCheck(fbApp, {
  provider: new ReCaptchaEnterpriseProvider("6LfSNwsuAAAAABFp2w4W04tyhrbin-m1NPnBFRRO"),
  isTokenAutoRefreshEnabled: true,
});
export const auth = getAuth(fbApp);
// ignoreUndefinedProperties : un champ vide ne fait plus échouer une écriture.
export const fs = initializeFirestore(fbApp, { ignoreUndefinedProperties: true, experimentalForceLongPolling: true });
export const APP_VERSION = "2026-12-29";

// ---------------------------------------------------------------- Plateforme pour la logique de jeu (js/server)
// Même interface que l'ancienne version serveur : la logique n'a pas eu besoin d'être réécrite.
function wrapSnap(s) { return { id: s.id, exists: s.exists(), ref: wrapRef(s.ref.path), data: () => s.data() }; }
function wrapRef(path) {
  const r = doc(fs, path);
  return { id: r.id, path, _r: r,
    get: async () => wrapSnap(await getDoc(r)),
    set: (d, o) => setDoc(r, d, o || {}),
    update: (d) => updateDoc(r, d),
    delete: () => deleteDoc(r),
    collection: (p) => wrapQuery(`${path}/${p}`) };
}
function wrapQuery(path, cons = []) {
  return {
    path,
    doc: (id) => wrapRef(id ? `${path}/${id}` : doc(collection(fs, path)).path),
    add: async (d) => wrapRef((await addDoc(collection(fs, path), d)).path),
    where: (f, op, v) => wrapQuery(path, [...cons, where(f, op, v)]),
    orderBy: (f, dir) => wrapQuery(path, [...cons, orderBy(f, dir)]),
    limit: (n) => wrapQuery(path, [...cons, limit(n)]),
    get: async () => { const s = await getDocs(query(collection(fs, path), ...cons)); const docs = s.docs.map(wrapSnap); return { docs, size: docs.length, empty: !docs.length }; },
  };
}
const db = {
  doc: wrapRef,
  collection: (p) => wrapQuery(p),
  runTransaction: (fn) => runTransaction(fs, (tx) => fn({
    get: async (ref) => wrapSnap(await tx.get(ref._r)),
    set: (ref, d, o) => { tx.set(ref._r, d, o || {}); },
    update: (ref, d) => { tx.update(ref._r, d); },
  })),
};

/** Appel direct à Claude depuis le navigateur, avec la clé de la campagne (comme EduSmart). */
async function claude(body, stream = false) {
  const key = PLATFORM.apiKey;
  if (!key) { const e = new Error("Clé Claude manquante"); e.status = 401; throw e; }
  let res;
  for (let attempt = 0; attempt < 4; attempt++) {
    res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" },
      body: JSON.stringify({ ...body, stream }),
    });
    if (![429, 500, 502, 503, 529].includes(res.status)) break;
    await new Promise((r) => setTimeout(r, 1500 * 2 ** attempt)); // surcharge : on réessaie
  }
  if (!res.ok) {
    let msg = res.statusText; try { msg = (await res.json()).error?.message || msg; } catch {}
    const e = new Error(msg); e.status = res.status; throw e;
  }
  if (!stream) return res.json();
  // Réponse longue (bible v2) : lecture du flux
  const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = ""; const texts = []; let stop = null;
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line.startsWith("data:")) continue;
      let ev; try { ev = JSON.parse(line.slice(5)); } catch { continue; }
      if (ev.type === "content_block_delta" && ev.delta?.type === "text_delta") texts.push(ev.delta.text);
      if (ev.type === "message_delta") stop = ev.delta?.stop_reason;
      if (ev.type === "error") { const e = new Error(ev.error?.message || "Erreur"); e.status = 500; throw e; }
    }
  }
  return { content: [{ type: "text", text: texts.join("") }], stop_reason: stop, usage: {} };
}

async function sha1(t) {
  const d = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(t));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const PLATFORM = {
  db, FieldValue: { serverTimestamp, increment, arrayUnion, arrayRemove, delete: deleteField },
  RULES: null, MONSTERS: null, BIBLE: null, apiKey: "",
  anthropic: { messages: { create: (b) => claude(b), stream: (b) => ({ finalMessage: () => claude(b, true) }) } },
  hash: sha1,
  illustrate: (cid, opts) => { import("./illustrate.js").then((m) => m.illustrate({ fbApp, fs, cid, ...opts })).catch((e) => console.warn(e)); },
  requestGm: (cid, reason) => server.gm.runGm(cid, reason).catch((e) => console.error(e)),
};
const server = {};
let ready = null;
/** Charge les données de règles puis la logique de jeu (une fois). */
export function loadServer() {
  if (!ready) ready = (async () => {
    const get = async (f, kind) => { const r = await fetch(url(f), { cache: "no-cache" }); if (!r.ok) throw new Error(`Fichier ${f} introuvable (${r.status})`); return kind === "text" ? r.text() : r.json(); };
    const [rules, monsters, bible, ardynPublic] = await Promise.all([
      get("../data/rules.json"), get("../data/monsters.json"), get("../data/bible-ardyn.md", "text"), get("../data/ardyn-public.md", "text").catch(() => ""),
    ]);
    S.ardynPublic = ardynPublic;
    Object.assign(PLATFORM, { RULES: rules, MONSTERS: monsters, BIBLE: bible });
    S.rules = rules;
    globalThis.__PLATFORM__ = PLATFORM;
    const [campaigns, characters, dice, gm, worlds, turns, combat, story] = await Promise.all([
      import("./server/campaigns.js"), import("./server/characters.js"), import("./server/dice.js"), import("./server/gm.js"), import("./server/worlds.js"), import("./server/turns.js"), import("./server/combat.js"), import("./server/story.js")]);
    Object.assign(server, { campaigns, characters, dice, gm, worlds, turns, combat, story });
  })().catch((e) => { ready = null; throw e; }); // on pourra réessayer
  return ready;
}

const ACTIONS = {
  createCampaign: () => server.campaigns.createCampaign, joinCampaign: () => server.campaigns.joinCampaign,
  updateCampaign: () => server.campaigns.updateCampaign, removeMember: () => server.campaigns.removeMember,
  setActiveCharacter: () => server.campaigns.setActiveCharacter, setApiKey: () => server.campaigns.setApiKey,
  rollAbilityScores: () => server.characters.rollAbilityScores, createCharacter: () => server.characters.createCharacter,
  levelUp: () => server.characters.levelUp, rest: () => server.characters.rest, inventory: () => server.characters.inventory,
  giveGold: () => server.characters.giveGold, setPrepared: () => server.characters.setPrepared, castSpell: () => server.characters.castSpell,
  useResource: () => server.characters.useResource, hostAdjust: () => server.characters.hostAdjust,
  roll: () => server.dice.roll,
  moveHero: () => server.combat.moveHero, makeRecap: () => server.story.makeRecap,
  submitTurn: () => server.turns.submitTurn, closeRound: () => server.turns.closeRound,
  askGm: () => server.gm.askGm, hostGmControl: () => server.gm.hostGmControl, translate: () => server.gm.translate, pingGm: () => server.gm.pingGm,
  consolidateWorld: () => server.gm.consolidateWorld, getWorldVersion: () => server.gm.getWorldVersion,
  createWorld: () => server.worlds.createWorld, updateWorld: () => server.worlds.updateWorld, editWorldEntry: () => server.worlds.editEntry,
};

/** Exécute une action de jeu (règles, dés, MJ). Même interface qu'avant : fn("roll", {...}). */
export async function fn(name, data = {}) {
  await loadServer();
  if (!S.user) throw new Error("Connecte-toi d'abord.");
  const f = ACTIONS[name]?.();
  if (!f) throw new Error(`Action inconnue : ${name}`);
  return f(S.user.uid, data);
}

// État global de l'appli
export const S = {
  user: null, displayName: "", rules: null,
  cid: null, campaign: null, chars: {}, log: [], subs: [], world: null, entries: [], worldSubs: [], worldId: null,
  view: null, listeners: new Set(),
};
/** Mon héros : celui marqué actif, sinon le plus récent que je possède dans cette campagne. */
export const myChar = () => {
  const uid = S.user?.uid; if (!uid) return null;
  const active = S.chars[S.campaign?.activeCharacters?.[uid]];
  if (active) return active;
  return Object.values(S.chars).filter((c) => c.ownerUid === uid && c.alive !== false).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0] || null;
};
export const myCharsLoaded = () => S.charsLoaded;
export const isHost = () => S.campaign?.ownerUid === S.user?.uid;
export const activeChars = () => Object.values(S.campaign?.activeCharacters || {}).map((id) => S.chars[id]).filter(Boolean);

/** Les vues s'abonnent aux changements et se redessinent. */
export function onChange(cb) { S.listeners.add(cb); return () => S.listeners.delete(cb); }
/** Erreur de lecture Firestore : on la garde pour l'afficher au lieu de rester bloqué en chargement. */
function listenError(what) { return (e) => { console.error(what, e); S.lastError = `${what} : ${e.code || ""} ${e.message || e}`; emit("error"); }; }
function emit(what) { for (const cb of [...S.listeners]) { try { cb(what); } catch (e) { console.error(e); } } }

export async function loadRules() { await loadServer(); return S.rules; }

export function openCampaign(cid) {
  if (S.cid === cid) return;
  closeCampaign();
  S.cid = cid; S.campaignError = false; S.lastError = null; S.charsLoaded = false;
  S.subs.push(onSnapshot(doc(fs, "campaigns", cid), (snap) => { S.campaign = snap.exists() ? { id: snap.id, ...snap.data() } : null; watchWorld(S.campaign?.worldId); emit("campaign"); illustrateForExternalGm(cid); },
    (e) => { listenError("Lecture de la campagne")(e); S.campaign = null; S.campaignError = true; emit("campaign"); }));
  S.subs.push(onSnapshot(doc(fs, "campaigns", cid, "secret", "config"), (snap) => { PLATFORM.apiKey = snap.exists() ? snap.data().apiKey || "" : ""; emit("key"); }, () => {}));
  S.subs.push(onSnapshot(collection(fs, "campaigns", cid, "characters"), (snap) => {
    S.chars = Object.fromEntries(snap.docs.map((d) => [d.id, { id: d.id, ...d.data() }])); S.charsLoaded = true; emit("chars");
  }, listenError("Lecture des personnages")));
  // « Nouveaux » messages = ceux jamais vus depuis l'ouverture, y compris ceux écrits par ce navigateur
  // (le MJ tourne chez celui qui appuie sur « Au MJ » : ses réponses doivent aussi être lues à voix haute).
  let seen = null;
  S.subs.push(onSnapshot(query(collection(fs, "campaigns", cid, "log"), orderBy("tms", "desc"), limit(160)), (snap) => {
    const docs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const fresh = seen ? docs.filter((d) => !seen.has(d.id)).reverse() : [];
    seen = new Set([...(seen || []), ...docs.map((d) => d.id)]);
    S.log = snap.docs.map((d) => ({ id: d.id, ...d.data() })).reverse();
    emit({ type: "log", fresh });
  }, listenError("Lecture du journal")));
}
/** MJ externe : le MJ tourne hors navigateur, donc un appareil de la table génère l'illustration de la nouvelle scène.
 *  Un seul appareil s'en charge (réservation en transaction) ; l'hôte d'abord, les autres prennent le relais après quelques secondes. */
const illustrationTried = new Set();
function illustrateForExternalGm(cid) {
  const c = S.campaign; const sc = c?.state?.scene;
  if (!c?.settings?.externalGm || !sc?.imagePending || sc.imageId || !sc.at || illustrationTried.has(sc.at)) return;
  if (Date.now() - sc.at > 10 * 60e3) return; // scène trop ancienne
  illustrationTried.add(sc.at);
  setTimeout(async () => {
    try {
      const ref = doc(fs, "campaigns", cid);
      const mine = await runTransaction(fs, async (tx) => {
        const s = (await tx.get(ref)).data()?.state?.scene;
        if (!s?.imagePending || s.imageId || s.at !== sc.at) return false;
        if (s.imageClaim && Date.now() - s.imageClaim.at < 3 * 60e3) return false;
        tx.update(ref, { "state.scene.imageClaim": { uid: S.user?.uid || "", at: Date.now() } });
        return true;
      });
      if (mine && S.cid === cid) PLATFORM.illustrate(cid, { scene: sc, prompt: sc.illustration || "", model: c.settings.imageModel, worldSetup: S.world?.setup, tone: c.settings.tone });
    } catch (e) { console.warn("Illustration (MJ externe)", e); }
  }, c.ownerUid === S.user?.uid ? 0 : 8000);
}

export function closeCampaign() {
  S.subs.forEach((u) => u()); S.subs = []; S.cid = null; S.campaign = null; S.chars = {}; S.log = [];
  PLATFORM.apiKey = "";
  watchWorld(null);
}

/** Le monde de la campagne : cadre, version, et entrées (toutes pour son créateur, seulement le codex pour les joueurs). */
function watchWorld(wid) {
  if (wid === S.worldId) return;
  S.worldSubs.forEach((u) => u()); S.worldSubs = []; S.world = null; S.entries = []; S.worldId = wid || null;
  if (!wid) return;
  S.worldSubs.push(onSnapshot(doc(fs, "worlds", wid), (snap) => {
    const first = !S.world; S.world = snap.exists() ? { id: snap.id, ...snap.data() } : null; emit("world");
    if (first && S.world) {
      const owner = S.world.ownerUid === S.user.uid;
      const q = owner ? collection(fs, "worlds", wid, "entries") : query(collection(fs, "worlds", wid, "entries"), where("revealed", "==", true));
      S.worldSubs.push(onSnapshot(q, (s2) => { S.entries = s2.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.at || 0) - (a.at || 0)); emit("world"); }, (e) => console.warn(e)));
    }
  }, (e) => { listenError("Lecture du monde")(e); S.worldError = true; emit("world"); }));
}
export const isWorldOwner = () => S.world?.ownerUid === S.user?.uid;
export function watchMyWorlds(cb) {
  return onSnapshot(query(collection(fs, "worlds"), where("ownerUid", "==", S.user.uid)), (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() }))), () => cb([]));
}

export async function postMessage(text, ooc = false) {
  const ch = myChar();
  await addDoc(collection(fs, "campaigns", S.cid, "log"), {
    type: ooc ? "ooc" : "player", uid: S.user.uid, authorName: ooc ? S.displayName : ch?.name || S.displayName,
    playerName: S.displayName, characterId: ch?.id || null, portrait: ch?.portrait || "🙂",
    text: text.slice(0, 2000), ts: serverTimestamp(), tms: Date.now(),
  });
}
export async function updateMyCharacter(id, patch) { await updateDoc(doc(fs, "campaigns", S.cid, "characters", id), patch); }

const withTimeout = (p, ms, label) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(`${label} : pas de réponse en ${ms / 1000} s`)), ms))]);
/** Teste chaque maillon de la connexion et renvoie un texte lisible (utilisé quand Firebase ne répond pas). */
export async function diagnose() {
  const lines = [`Réseau du navigateur : ${navigator.onLine ? "en ligne" : "hors ligne"}`];
  const step = async (name, fn) => { try { const r = await withTimeout(fn(), 7000, name); lines.push(`${name} : OK${r ? " (" + r + ")" : ""}`); } catch (e) { lines.push(`${name} : ÉCHEC — ${e.code || e.message}`); } };
  await step("Jeton de connexion", async () => { await auth.currentUser.getIdToken(true); });
  await step("Accès à Google (identitytoolkit)", async () => { await fetch("https://identitytoolkit.googleapis.com/", { mode: "no-cors" }); });
  await step("Accès à Firestore", async () => { await fetch("https://firestore.googleapis.com/", { mode: "no-cors" }); });
  await step("Lecture de ta fiche", async () => { const d = await getDoc(doc(fs, "campaigns", "diagnostic-inexistant")); return d.exists() ? "" : "lecture possible"; });
  return lines.join("\n");
}

export function watchMyCampaigns(cb) {
  const q = query(collection(fs, "campaigns"), where("members", "array-contains", S.user.uid));
  const toList = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  let got = false;
  const unsub = onSnapshot(q, (snap) => { got = true; cb(toList(snap)); }, (e) => { got = true; listenError("Liste des campagnes")(e); cb(null, e); });
  // Si la connexion temps réel ne répond pas : lecture simple, puis diagnostic détaillé.
  const t = setTimeout(async () => {
    if (got) return;
    try { const snap = await withTimeout(getDocs(q), 6000, "Lecture des campagnes"); if (!got) { got = true; cb(toList(snap)); } }
    catch (e) {
      if (got) return;
      const d = await diagnose();
      if (!got) { got = true; cb(null, new Error(`${e.code || e.message}\n${d}`)); }
    }
  }, 8000);
  return () => { clearTimeout(t); unsub(); };
}

export function go(hash) { if (location.hash !== hash) location.hash = hash; else window.dispatchEvent(new HashChangeEvent("hashchange")); }

// Libellés français
export const KIND_FR = { skill: "Test", check: "Test", save: "Sauvegarde", attack: "Attaque", initiative: "Initiative", death: "Jet contre la mort", damage: "Dégâts", custom: "Jet" };
export const MOOD_ICON = { calme: "🌿", mystère: "🌫️", tension: "⚡", combat: "⚔️", fête: "🎉", repos: "🔥", danger: "☠️" };
