"""Lit fr_spells_2_9.txt et développe ses raccourcis : {clé: (description, aux niveaux supérieurs)}."""
import os, re
DOM = ("Un lien télépathique vous unit tant que vous êtes sur le même plan : à votre tour, sans action, vous lui donnez des ordres (« attaque », « va là-bas », « rapporte ceci ») qu'elle suit de son mieux ; sans ordre, elle se protège. "
       "Lui faire utiliser sa réaction coûte la vôtre. Chaque fois que la cible subit des dégâts, elle refait la sauvegarde et se libère en cas de réussite.")
def load(level_of):
    out = {}
    for line in open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "fr_spells_2_9.txt"), encoding="utf-8"):
        line = line.strip()
        if not line or line.startswith("#"): continue
        parts = [p.strip() for p in line.split(" @ ")]
        key, desc, hi = parts[0], parts[1], parts[2] if len(parts) > 2 else ""
        lv = level_of(key)
        def f(t):
            t = t.replace("{dom}", DOM)
            t = re.sub(r"\{S:([^|]+)\|([^|]+)\|([^}]+)\}", lambda m: f"sauvegarde {'d’' if m[1][0] in 'AEIOU' else 'de '}{m[1]} : {m[2]} dégâts {m[3]} en cas d'échec, la moitié en cas de réussite.".replace("’", "'"), t)
            t = re.sub(r"\{\+(\w+)\}", lambda m: f"+{m[1]} dégâts par niveau d'emplacement au-delà du {lv}.", t)
            t = t.replace("{cible}", f"Une cible de plus par niveau d'emplacement au-delà du {lv}.")
            t = re.sub(r"\s\s/\s\s", "\n", t)
            t = re.sub(r"(^|\n|\*\* )sauvegarde", lambda m: m[1] + "Sauvegarde", t)
            return t.replace("réussite. (une fois par tour au plus).", "réussite (une fois par tour au plus).")
        assert key not in out, key
        out[key] = (f(desc), f(hi))
    return out
