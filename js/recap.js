// « Précédemment… » : proposé quand on reprend l'aventure après une pause.
import { S, fn, fs } from "./core.js";
import { h, md, toast, errMsg, busy } from "./ui.js";
import { lastSession, sessionPaused } from "./session.js";
import { speak, stopSpeech, speechSupported, unlockSpeech } from "./speech.js";
import { doc, getDoc } from "../vendor/firebase/firebase-firestore.js";

const dismissed = new Set();
/** Bandeau à placer au-dessus du récit (vide s'il n'y a rien à rappeler). */
export function recapBanner(onChange) {
  if (dismissed.has(S.cid) || S.campaign?.state?.combat?.active || !sessionPaused(S.log)) return null;
  const b = h("button", { class: "btn primary" }, "📖 Précédemment…"); b.onclick = busy(b, async () => { await openRecap(); });
  return h("div", { class: "request recap-banner" }, h("div", { class: "what" }, h("b", {}, "L'aventure reprend"), h("div", { class: "small muted" }, "Un rappel de la dernière séance ?")), b,
    h("button", { class: "icon-btn", "aria-label": "Fermer", onclick: () => { dismissed.add(S.cid); onChange?.(); } }, "✕"));
}

export async function openRecap() {
  let r; try { r = await fn("makeRecap", { campaignId: S.cid }); } catch (e) { return toast(errMsg(e), "error"); }
  document.querySelector(".recap")?.remove();
  const ses = lastSession(S.log); const imgs = ses.filter((e) => e.type === "image").slice(-3); const st = S.campaign?.state || {};
  const ch = st.story?.chapters || [];
  const gallery = h("div", { class: "recap-imgs" });
  imgs.forEach((e) => getDoc(doc(fs, "campaigns", S.cid, "images", e.imageId)).then((d) => { if (d.exists()) gallery.append(h("figure", {}, h("img", { src: d.data().data, alt: e.text || "Illustration de la scène" }), e.text ? h("figcaption", {}, e.text) : null)); }).catch(() => {}));
  const names = (r.moments || []).filter((m) => S.chars[m.characterId]);
  const close = () => { stopSpeech(); wrap.remove(); document.removeEventListener("keydown", key); dismissed.add(S.cid); document.querySelector(".recap-banner")?.remove(); };
  const key = (e) => e.key === "Escape" && close();
  const say = h("button", { class: "btn" }, "🔊 Lire à voix haute");
  say.onclick = () => { unlockSpeech(); stopSpeech(); speak(`Précédemment. ${r.text} ${names.map((m) => m.text).join(" ")}`, true); };
  const wrap = h("div", { class: "recap", role: "dialog", "aria-modal": "true", "aria-label": "Précédemment" },
    h("div", { class: "recap-in" }, h("p", { class: "recap-over" }, S.campaign.name, ch.length ? ` · chapitre ${ch.length}, ${ch[ch.length - 1].title}` : ""), h("h1", {}, "Précédemment…"), gallery,
      h("div", { class: "entry gm", html: md(r.text) }),
      names.length ? h("div", { class: "recap-heroes" }, ...names.map((m) => { const c = S.chars[m.characterId]; return h("div", { class: "recap-hero" }, h("div", { class: "portrait" }, c.portrait || "🛡️"), h("div", {}, h("b", {}, c.name), h("div", { class: "small" }, m.text))); })) : null,
      h("div", { class: "row recap-act" }, speechSupported() ? say : null, h("button", { class: "btn primary", onclick: close }, "Reprendre l'aventure"))));
  document.body.append(wrap); document.addEventListener("keydown", key); wrap.querySelector(".btn.primary").focus({ preventScroll: true });
}
