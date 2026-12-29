// Déplacements des héros sur le plan de combat.
import { HttpsError, db, RULES, loadCampaign } from "./common.js";
import { derive } from "../engine.js";
import { ensureBoard, reachable, speedCells, guessArena } from "../board.js";

/** Le joueur dont c'est le tour déplace son héros (dans la limite de sa vitesse), ou revient à sa case de départ. */
export async function moveHero(uid, { campaignId, x, y, reset = false }) {
  const { data } = await loadCampaign(campaignId, uid);
  const cur0 = data.state?.combat?.order?.[data.state.combat.turn || 0];
  const snapCh = cur0?.characterId ? await db.doc(`campaigns/${campaignId}/characters/${cur0.characterId}`).get() : null;
  const ref = db.doc(`campaigns/${campaignId}`);
  return db.runTransaction(async (tx) => {
    const c = (await tx.get(ref)).data(); const st = c.state || {}; const cb = st.combat;
    if (!cb?.active) throw new HttpsError("failed-precondition", "Aucun combat en cours.");
    if ((st.gmBusy && Date.now() - (st.gmBusySince || 0) < 120e3) || st.gmWaiting) throw new HttpsError("failed-precondition", "Le MJ est en train de jouer : attends sa réponse.");
    if (cb.order.some((o) => o.init == null)) throw new HttpsError("failed-precondition", "Lancez d'abord l'initiative.");
    const me = cb.order[cb.turn || 0];
    if (me?.kind !== "pc" || me.characterId !== cur0?.characterId || !snapCh?.exists) throw new HttpsError("failed-precondition", "Ce n'est pas le tour d'un héros.");
    const ch = { id: me.characterId, ...snapCh.data() };
    if (ch.ownerUid !== uid && c.ownerUid !== uid) throw new HttpsError("permission-denied", `C'est au tour de ${ch.name}.`);
    ensureBoard(cb, guessArena(st.scene));
    if (reset) {
      if (cb.from) { me.x = cb.from.x; me.y = cb.from.y; }
      cb.from = null; cb.moved = 0;
    } else {
      const speed = (ch.hp?.current || 0) <= 0 ? 0 : speedCells(derive(RULES, ch).speed, ch.conditions);
      const cost = reachable(cb, me.id, speed - (cb.moved || 0)).get(`${x},${y}`);
      if (!cost) throw new HttpsError("failed-precondition", "Cette case est hors de portée.");
      cb.from ||= { x: me.x, y: me.y };
      me.x = x; me.y = y; cb.moved = (cb.moved || 0) + cost;
    }
    tx.update(ref, { "state.combat": cb });
    return { ok: true, moved: cb.moved };
  });
}
