// Intrigue de campagne : chapitres, adversaire récurrent, quêtes personnelles, moments forts et récap de séance.
// Le plan secret du MJ est dans campaigns/{cid}/secret/gm.story ; ce que les joueurs voient est dans state.story.
import { db, addLog, str, HttpsError, loadCampaign, logger, platform, DEFAULT_SETTINGS } from "./common.js";
import { lastSession } from "../session.js";

const O = (props, required = []) => ({ type: "object", properties: props, required });
const T = { type: "string" };
export const STORY_TOOLS = [
  { name: "plan_story", description: "Prépare en secret l'intrigue de la campagne : 3 à 5 chapitres, un adversaire récurrent et une quête personnelle par héros. À faire une seule fois, au début ; rappelle-le seulement pour réviser le plan si les joueurs l'ont rendu caduc.",
    input_schema: O({ title: { type: "string", description: "Titre de la campagne visible des joueurs, sans rien dévoiler" }, premise: { type: "string", description: "Le fil secret en 2 ou 3 phrases" },
      villain: O({ name: T, identity: { type: "string", description: "Qui il est, sa façade" }, goal: { type: "string", description: "Ce qu'il veut et pourquoi il pense avoir raison" }, next_move: { type: "string", description: "Son prochain coup" } }, ["name", "goal", "next_move"]),
      chapters: { type: "array", items: O({ title: T, goal: { type: "string", description: "Enjeu et fin probable" } }, ["title", "goal"]) },
      personal: { type: "array", items: O({ character_id: T, title: T, hook: { type: "string", description: "Accroche connue du joueur" }, secret: { type: "string", description: "Vérité cachée et lien avec l'intrigue" } }, ["character_id", "title", "hook"]) } }, ["title", "premise", "villain", "chapters"]) },
  { name: "next_chapter", description: "Clôt le chapitre en cours (fin d'un arc, victoire ou défaite importante) et ouvre le suivant. Environ un chapitre toutes les une à deux séances.",
    input_schema: O({ recap: { type: "string", description: "Bilan du chapitre qui s'achève, 2 ou 3 phrases, visible des joueurs" }, title: { type: "string", description: "Titre du nouveau chapitre (par défaut, celui du plan)" } }, ["recap"]) },
  { name: "villain_update", description: "L'adversaire agit : note son prochain coup (secret) et, si les héros viennent d'apprendre quelque chose sur lui, ce qu'ils en savent.",
    input_schema: O({ next_move: T, known_name: { type: "string", description: "Nom ou surnom sous lequel les héros le connaissent" }, known: { type: "string", description: "Ce que les héros savent de lui, sans secret" } }) },
  { name: "personal_quest", description: "Crée ou fait avancer la quête personnelle d'un héros (passé, promesse, famille, rêve). notes est visible des joueurs.",
    input_schema: O({ character_id: T, title: T, status: { type: "string", enum: ["active", "done", "failed"] }, notes: T, secret: T }, ["character_id", "status"]) },
  { name: "highlight", description: "Retient un moment fort d'un héros (idée brillante, critique héroïque, sacrifice, réplique) pour le récap de la prochaine séance. Un par héros et par séance environ.",
    input_schema: O({ character_id: T, text: { type: "string", description: "Une phrase au passé" } }, ["character_id", "text"]) },
  { name: "plot_lead", description: "Suit une piste de l'intrigue, en secret : ce qu'elle cache, comment tu l'as présentée, et si les héros l'ont vue, suivie ou laissée passer. Appelle-le chaque fois que tu glisses une piste et chaque fois que son sort change.",
    input_schema: O({ title: { type: "string", description: "Nom court et stable de la piste" }, truth: { type: "string", description: "Ce qu'elle révèle vraiment" }, vector: { type: "string", description: "Le moyen employé cette fois (ex. la voyageuse à l'auberge, un avis de recherche, une rumeur du port)" },
      status: { type: "string", enum: ["semee", "remarquee", "suivie", "ignoree", "resolue", "perdue"], description: "semee = présente mais pas remarquée ; ignoree = les héros sont passés à côté ou s'en détournent" } }, ["title", "status"]) },
  { name: "session_recap", description: "Écrit le « Précédemment… » affiché aux joueurs au début de la prochaine séance. À utiliser en fin de séance.",
    input_schema: O({ text: { type: "string", description: "80 à 140 mots, au présent, sans révéler de secret, finit sur le suspense" }, moments: { type: "array", items: O({ character_id: T, text: T }, ["character_id", "text"]) } }, ["text"]) },
];

/** Repos d'une piste ignorée, en nombre de récits du MJ : de plus en plus long. */
const REST = [8, 14, 22];
/** Compte les récits du MJ : c'est l'horloge des pistes en sommeil. */
export async function tickStory(cid) {
  const ref = db.doc(`campaigns/${cid}/secret/gm`); const sec = (await ref.get()).data() || {};
  if (sec.story?.chapters?.length) await ref.update({ "story.beat": (sec.story.beat || 0) + 1 });
}

const findChar = (ctx, id) => ctx.chars.find((c) => c.id === id) || ctx.chars.find((c) => c.name.toLowerCase() === String(id || "").toLowerCase());
async function save(ctx) {
  await db.doc(`campaigns/${ctx.cid}/secret/gm`).update({ story: ctx.secret.story || {} });
  await db.doc(`campaigns/${ctx.cid}`).update({ "state.story": ctx.c.state.story || {} });
}

/** Exécute un outil d'intrigue. Renvoie undefined si l'outil n'est pas ici. */
export async function execStory(ctx, name, input) {
  if (!STORY_TOOLS.some((t) => t.name === name)) return undefined;
  ctx.c.state ||= {};
  const pub = (ctx.c.state.story ||= {}); const sec = (ctx.secret.story ||= {});
  switch (name) {
    case "plan_story": {
      const list = (input.chapters || []).slice(0, 8).map((c) => ({ title: str(c.title, 80), goal: str(c.goal, 500) })).filter((c) => c.title);
      if (!list.length) return "Erreur : donne au moins un chapitre.";
      const first = !pub.chapters?.length;
      const n = first ? 1 : pub.chapters.length;
      sec.premise = str(input.premise, 900);
      const v = input.villain || {}; sec.villain = { name: str(v.name, 80), identity: str(v.identity, 400), goal: str(v.goal, 400), next_move: str(v.next_move, 400) };
      // Plan révisé : les chapitres déjà joués sont conservés, le nouveau plan remplace la suite.
      sec.chapters = first ? list : [...(sec.chapters || []).slice(0, n), ...list.filter((c) => !(sec.chapters || []).slice(0, n).some((k) => k.title === c.title))];
      pub.title = str(input.title, 80) || pub.title || "";
      if (first) pub.chapters = [{ title: list[0].title, status: "active", at: Date.now() }];
      const added = [];
      for (const p of input.personal || []) { const ch = findChar(ctx, p.character_id); if (ch && !(pub.personal || {})[ch.id]) { setPersonal(pub, sec, ch, { title: p.title, notes: p.hook, status: "active", secret: p.secret }); added.push(ch.name); } }
      await save(ctx);
      if (first) await addLog(ctx.cid, { type: "chapter", n: 1, text: pub.chapters[0].title });
      return `Intrigue enregistrée (${sec.chapters.length} chapitres, adversaire : ${sec.villain.name}${added.length ? ", quêtes personnelles : " + added.join(", ") : ""}). Ne la dévoile pas : fais-la découvrir.`;
    }
    case "next_chapter": {
      if (!pub.chapters?.length) return "Erreur : prépare d'abord l'intrigue avec plan_story.";
      const i = pub.chapters.length;
      pub.chapters[i - 1] = { ...pub.chapters[i - 1], status: "done", recap: str(input.recap, 600), endedAt: Date.now() };
      const title = str(input.title, 80) || sec.chapters?.[i]?.title;
      if (!title) { await save(ctx); await addLog(ctx.cid, { type: "chapter", n: i, end: true, text: pub.chapters[i - 1].title }); return "Dernier chapitre clos. Offre un épilogue, ou prépare une suite avec plan_story puis next_chapter."; }
      sec.chapters ||= []; if (!sec.chapters[i]) sec.chapters[i] = { title, goal: "" };
      pub.chapters.push({ title, status: "active", at: Date.now() });
      await save(ctx); await addLog(ctx.cid, { type: "chapter", n: i + 1, text: title });
      return `Chapitre ${i + 1} ouvert : ${title}.${sec.chapters[i].goal ? " Enjeu : " + sec.chapters[i].goal : ""}`;
    }
    case "villain_update": {
      if (input.next_move) sec.villain = { ...(sec.villain || {}), next_move: str(input.next_move, 400) };
      if (input.known || input.known_name) pub.villain = { name: str(input.known_name, 80) || pub.villain?.name || "Un ennemi dans l'ombre", known: str(input.known, 500) || pub.villain?.known || "" };
      await save(ctx); return "Adversaire mis à jour.";
    }
    case "personal_quest": {
      const ch = findChar(ctx, input.character_id); if (!ch) return "Erreur : héros introuvable.";
      const before = pub.personal?.[ch.id];
      if (!before && !input.title) return "Erreur : donne un titre à cette nouvelle quête.";
      setPersonal(pub, sec, ch, input); await save(ctx);
      const q = pub.personal[ch.id];
      if (!before) await addLog(ctx.cid, { type: "system", text: `🧭 Quête personnelle de ${ch.name} : ${q.title}` });
      else if (input.status !== "active" && before.status === "active") await addLog(ctx.cid, { type: "system", text: `🧭 ${ch.name} ${input.status === "done" ? "accomplit" : "échoue dans"} sa quête personnelle : ${q.title}` });
      return "Quête personnelle enregistrée.";
    }
    case "plot_lead": {
      const title = str(input.title, 80); if (!title) return "Erreur : titre manquant.";
      const beat = sec.beat || 0; const list = (sec.leads ||= []);
      let l = list.find((x) => x.title.toLowerCase() === title.toLowerCase());
      if (!l) { l = { title, truth: "", vectors: [], misses: 0 }; list.push(l); }
      const vec = str(input.vector, 120);
      if (vec && l.sleepUntil > beat && !l.vectors.includes(vec) && ["semee", "remarquee"].includes(input.status)) return `Trop tôt : les héros ont laissé passer « ${l.title} ». Laisse-la dormir encore ${l.sleepUntil - beat} récits et occupe-toi d'autre chose. Retire-la de ton récit.`;
      if (input.truth) l.truth = str(input.truth, 400);
      if (vec && !l.vectors.includes(vec)) l.vectors = [...l.vectors, vec].slice(-6);
      if (input.status === "ignoree" && l.status !== "ignoree") { l.misses += 1; l.sleepUntil = beat + REST[Math.min(l.misses, REST.length) - 1]; }
      l.status = input.status; l.beat = beat;
      sec.leads = list.filter((x) => !["resolue", "perdue"].includes(x.status) || x === l).slice(-14);
      await save(ctx);
      return l.status === "ignoree" ? `Noté. « ${l.title} » dort pendant ${l.sleepUntil - beat} récits. Quand elle reviendra, ce sera par un tout autre moyen que : ${l.vectors.join(" ; ") || "le précédent"}.` : "Piste notée.";
    }
    case "highlight": {
      const ch = findChar(ctx, input.character_id); if (!ch) return "Erreur : héros introuvable.";
      pub.highlights = [...(pub.highlights || []), { characterId: ch.id, text: str(input.text, 240), at: Date.now() }].slice(-24);
      await save(ctx); return "Moment fort retenu.";
    }
    case "session_recap": {
      await saveRecap(ctx.cid, { text: str(input.text, 1800), moments: cleanMoments(ctx.chars, input.moments), by: "mj" });
      return "Récap prêt pour la prochaine séance.";
    }
  }
}
function setPersonal(pub, sec, ch, q) {
  pub.personal ||= {}; const old = pub.personal[ch.id] || {};
  // Une quête terminée laisse la place à une nouvelle : on garde la trace de l'ancienne.
  if (old.status && old.status !== "active" && q.title && q.title !== old.title) pub.past = [...(pub.past || []), { characterId: ch.id, title: old.title, status: old.status }].slice(-20);
  pub.personal[ch.id] = { title: str(q.title, 100) || old.title || "", status: q.status || "active", notes: str(q.notes, 400) || (q.title && q.title !== old.title ? "" : old.notes || ""), at: Date.now() };
  if (q.secret) { sec.personal ||= {}; sec.personal[ch.id] = str(q.secret, 500); }
}

/** Partie « intrigue » du contexte du MJ. */
export function storyContext(c, chars, secret) {
  const pub = c.state?.story || {}, sec = secret.story || {}; const out = [];
  if (!pub.chapters?.length) {
    if (!chars.length || c.state?.combat?.active) return "";
    return `## Intrigue à préparer (avant ton récit)\nAucun plan n'existe encore. Appelle plan_story MAINTENANT : 3 à 5 chapitres, un adversaire récurrent humain et crédible (jamais un personnage des romans, jamais lié aux secrets de l'auteur), et une quête personnelle pour chaque héros tirée de son histoire. Si la partie est déjà commencée, bâtis le plan sur ce qui s'est passé (résumé, quêtes, PNJ connus) sans rien contredire. Si une piste y a déjà été trop appuyée, ou si les héros s'en sont détournés, enregistre-la avec plot_lead (ignoree) et laisse-la dormir. Sois concis. Poursuis ensuite normalement la scène, sans mentionner ce travail.`;
  }
  const n = pub.chapters.length, cur = pub.chapters[n - 1];
  out.push(`## Intrigue (plan SECRET, ne jamais le dévoiler)\nCampagne « ${pub.title} ». ${sec.premise || ""}`);
  out.push((sec.chapters || []).map((ch, i) => `${i < n - 1 || (i === n - 1 && cur.status === "done") ? "✓" : i === n - 1 ? "➡️" : "·"} ${i + 1}. ${pub.chapters[i]?.title || ch.title} — ${pub.chapters[i]?.recap || ch.goal}`).join("\n"));
  if (sec.villain?.name) out.push(`Adversaire : ${sec.villain.name}. ${sec.villain.identity || ""} But : ${sec.villain.goal}. Prochain coup : ${sec.villain.next_move}. Les héros savent : ${pub.villain ? `${pub.villain.name} — ${pub.villain.known}` : "rien encore"}.`);
  if (sec.leads?.length) {
    const beat = sec.beat || 0; const FR = { semee: "glissée, pas remarquée", remarquee: "remarquée", suivie: "suivie en ce moment", ignoree: "laissée de côté" };
    out.push("Pistes en cours :\n" + sec.leads.filter((l) => FR[l.status]).map((l) => `- ${l.title} (${FR[l.status]}${l.status === "ignoree" ? (l.sleepUntil > beat ? ` ; EN SOMMEIL encore ${l.sleepUntil - beat} récits : n'y fais aucune allusion` : " ; peut revenir, par un moyen entièrement nouveau et sans insister") : ""}) : ${l.truth}${l.vectors.length ? ` [moyens déjà employés, à ne pas réutiliser : ${l.vectors.join(" ; ")}]` : ""}`).join("\n"));
  }
  const pers = chars.map((ch) => { const q = pub.personal?.[ch.id]; return q ? `- ${ch.name} : [${q.status}] ${q.title}. ${q.notes}${sec.personal?.[ch.id] ? " (secret : " + sec.personal[ch.id] + ")" : ""}` : `- ${ch.name} : aucune ; crée-la avec personal_quest quand l'occasion se présente.`; });
  out.push("Quêtes personnelles :\n" + pers.join("\n"));
  return out.join("\n");
}

// ---------------------------------------------------------------- « Précédemment… »
const cleanMoments = (chars, list) => (Array.isArray(list) ? list : []).map((m) => { const ch = chars.find((x) => x.id === m.character_id || x.name === m.character_id || x.name === m.hero); return ch ? { characterId: ch.id, text: str(m.text, 240) } : null; }).filter(Boolean).slice(0, 8);
async function saveRecap(cid, r) { const recap = { ...r, at: Date.now() }; await db.doc(`campaigns/${cid}`).update({ "state.recap": recap }); return recap; }

const RECAP_PROMPT = `Tu écris le « Précédemment… » d'une campagne de jeu de rôle familiale, lu à voix haute au début de la séance. À partir du journal de la dernière séance, réponds UNIQUEMENT avec un objet JSON : {"text":"…","moments":[{"hero":"Nom exact","text":"…"}]}.
- text : 80 à 140 mots, en français, au présent, ton d'épopée sobre ; rappelle où sont les héros, ce qui vient d'arriver et la question restée en suspens. Rien que des faits du journal, aucune invention, aucun secret.
- moments : pour chaque héros présent dans le journal, une phrase sur son meilleur moment (une vraie action du journal).`;

/** Prépare le récap de la dernière séance (une fois) ; tous les joueurs voient ensuite le même. */
export async function makeRecap(uid, { campaignId, force = false }) {
  const { data: c } = await loadCampaign(campaignId, uid);
  const docs = (await db.collection(`campaigns/${campaignId}/log`).orderBy("tms", "desc").limit(220).get()).docs.map((d) => d.data()).reverse();
  const ses = lastSession(docs);
  if (!ses.length) throw new HttpsError("failed-precondition", "L'aventure n'a pas encore commencé.");
  const end = ses[ses.length - 1].tms;
  const have = c.state?.recap;
  if (have && !force && have.at >= end) return have;
  const chars = (await db.collection(`campaigns/${campaignId}/characters`).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  const s = { ...DEFAULT_SETTINGS, ...(c.settings || {}) };
  if (platform.apiKey && !s.externalGm) {
    try {
      const lines = ses.filter((e) => ["gm", "player", "system", "chapter"].includes(e.type)).map((e) => `[${e.type === "gm" ? "MJ" : e.type === "player" ? e.authorName : "Système"}] ${e.text}`).join("\n").slice(-24000);
      const resp = await platform.anthropic.messages.create({ model: s.helperModel, max_tokens: 900, system: RECAP_PROMPT, messages: [{ role: "user", content: `Héros : ${chars.map((x) => x.name).join(", ")}\n\nJournal de la dernière séance :\n${lines}` }] });
      const raw = resp.content.filter((b) => b.type === "text").map((b) => b.text).join("");
      const j = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1));
      if (j.text) return saveRecap(campaignId, { text: str(j.text, 1800), moments: cleanMoments(chars, j.moments), by: "ia" });
    } catch (e) { logger.warn("Récap : version simple", e); }
  }
  return saveRecap(campaignId, { ...simpleRecap(c, ses), by: "simple" });
}
/** Sans IA : dernier récit du MJ + moments forts notés pendant la séance. */
function simpleRecap(c, ses) {
  const st = c.state || {}; const start = ses[0].tms; const gms = ses.filter((e) => e.type === "gm");
  const chap = st.story?.chapters?.slice(-1)[0];
  const last = String(gms[gms.length - 1]?.text || "").replace(/\*\*/g, "");
  const cut = last.length > 700 ? "…" + last.slice(-700).replace(/^\S*\s/, "") : last;
  const text = [chap ? `Chapitre ${st.story.chapters.length} : ${chap.title}.` : "", cut || "Les héros reprennent la route."].filter(Boolean).join("\n\n");
  const byHero = {}; for (const m of st.story?.highlights || []) if (m.at >= start) byHero[m.characterId] = m.text;
  return { text, moments: Object.entries(byHero).map(([characterId, t]) => ({ characterId, text: t })) };
}
