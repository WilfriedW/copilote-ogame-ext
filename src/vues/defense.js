/* ---------- le sous-onglet Défense ----------
   La carte du modèle de défense et de ce qui manque à chaque planète
   (`VIEWS_DEFENSE`). Les calculs vivent dans src/defense/defense.js : ce
   module ne fait que les dessiner.

   Module des vues (issue #49), calé sur l'issue #17. app.js réassemble `VIEWS` à
   partir des morceaux de chaque onglet. Les morceaux que les Réglages
   réemploient (`defModeleCarte`, `defPicker`, `defPersoLive`) vivent ici aussi. */
import { gabCarte, gabNiv, gabRemede } from './carte.js';
import { planeteVue } from '../securite/phalanges.js';
import { API } from '../core/serveur.js';
import { coordLink } from '../jeu/liens.js';
import { S } from '../core/etat.js';
import { meteoVoit, meteoFiltre } from '../meteo.js';
import { fold, carteHtml, lignePlanete, plierTout, planeteDuJeu, poseChoixPlanete, choixPlaneteBrut } from './navigation.js';
import { infoBulle } from './commun.js';
import { fmtLigne, fmt, esc, costHtml, nf, nf1, fmtCourt, num, planetRef, planetHue } from '../core/format.js';
import {
  DEF, DEF_MODELES, defModele, defRatio, defAncre, defPalierDe,
  defBloqueTexte, defPlan, defPalierOpts, DEF_SOURCE, DEF_ABR, defAncreRecette,
  defRecette, packCost, defLigne, DEF_RATIO, DEF_DUREES, DEF_PLANCHERS
} from '../defense/defense.js';
import { planetesEnOrdre } from './ordre-planetes.js';
import { SILO_PLACES, siloVise, missilesAuSol, interceptionsManquantes } from '../defense/missiles.js';
import { secu } from '../securite/securite.js';
import { abriReglages } from '../regles/moteur.js';
/** Une planète dans l'onglet Défense : son modèle, ses pièces, son manque.
    Les deux menus portent `data-dp` : c'est lui qui distingue la surcharge
    d'une planète du réglage global, qui n'en a pas. */
/* ---------- une planète à la fois (ENH-475) ----------
   Huit lignes empilées obligeaient à descendre pour trouver une planète. Une
   seule ligne la choisit : ‹ et › passent à la voisine, ▾ ouvre la liste, et
   une rangée de points à la couleur de chaque planète dit laquelle manque de
   défense. La taille ne dépend pas du nom : un nom long finit en « … ».
   Choix de Wilfried (2026-12-10) parmi quatre maquettes. Le choix est celui de
   tout le panneau (ENH-483) ; jamais posé, c'est la planète ouverte dans le jeu. */
/** Retient la planète montrée (commune à tout le panneau depuis ENH-483). */
export function poseDefChoix(id){ poseChoixPlanete(id); }
/** La planète choisie ('' : toutes) ; jamais choisie, la planète du jeu. */
function defChoisie(ps){
  const brut = choixPlaneteBrut();
  if(brut === '') return '';
  if(ps.some(p => p.id === brut)) return brut;
  const ici = planeteDuJeu();
  return ici && ps.some(p => p.id === ici.id) ? ici.id : (ps[0] || {}).id || '';
}
/** La ligne ‹ planète ▾ ›, les points, puis la planète choisie (ou toutes). */
function defPlanetes(){
  const ps = planetesEnOrdre(), choix = defChoisie(ps);
  const etats = ps.map(p => defEtat(defPlan(p)));
  if(ps.length < 2) return ps.map(p => defCarte(p)).join('');
  const n = etats.filter(e => !e.ok && e.connu).length, i = ps.findIndex(p => p.id === choix);
  const pc = p => { const h = planetHue(planetRef(p)); return h == null ? '' : ` style="--pc:var(--p${h})"`; };
  const etat = e => `<span class="et ${e.ok ? 'ok' : 'ko'}">${esc(e.ok ? '✓ tenu' : e.long.replace(', payable', ''))}</span>`;
  const tous = `${n ? `${n} à compléter` : 'modèle tenu partout'}`;
  const cur = i < 0
    ? `<span class="nm">Toutes les planètes</span><span class="et ${n ? 'ko' : 'ok'}">${tous}</span>`
    : `<span class="nm">${esc(ps[i].name)}</span><span class="co">${esc(ps[i].coords || '')}</span>${etat(etats[i])}`;
  const prev = i < 0 ? ps[ps.length - 1] : ps[(i - 1 + ps.length) % ps.length];
  const next = i < 0 ? ps[0] : ps[(i + 1) % ps.length];
  const liste = `<button type="button" class="defnav-opt" data-defpl="" aria-pressed="${i < 0}"><span class="nm">Toutes les planètes</span><span class="et ${n ? 'ko' : 'ok'}">${tous}</span></button>`
    + ps.map((p, k) => `<button type="button" class="defnav-opt" data-defpl="${esc(p.id)}" aria-pressed="${k === i}"${pc(p)}><span class="pt"></span><span class="nm">${esc(p.name)}</span><span class="co">${esc(p.coords || '')}</span>${etat(etats[k])}</button>`).join('');
  const barre = `<div class="defnav">
      <button type="button" class="defnav-ar" data-defpl="${esc(prev.id)}" title="${esc(prev.name)}" aria-label="Planète précédente : ${esc(prev.name)}">‹</button>
      <details class="defnav-cur"${i < 0 ? '' : pc(ps[i])}><summary>${cur}<span class="dd">▾</span></summary><div class="defnav-liste" role="listbox" aria-label="Quelle planète">${liste}</div></details>
      <button type="button" class="defnav-ar" data-defpl="${esc(next.id)}" title="${esc(next.name)}" aria-label="Planète suivante : ${esc(next.name)}">›</button>
    </div>
    <div class="defnav-pts">${ps.map((p, k) => `<button type="button" data-defpl="${esc(p.id)}" class="${k === i ? 'on' : ''}${etats[k].ok ? '' : ' ko'}"${pc(p)} title="${esc(`${p.name} ${p.coords || ''} · ${etats[k].long}`)}" aria-label="${esc(p.name)}"></button>`).join('')}</div>`;
  if(i < 0) return barre + plierTout('def', ps.length) + ps.map(p => defCarte(p)).join('');
  return barre + defCarte(ps[i]).replace(/^(\s*<details\b[^>]*?)(\s+open)?>/, '$1 open>');
}
/** L'état d'une planète en deux mots pour sa pastille. */
function defEtat(d){
  if(!d) return { ok:false, connu:false, court:'?', long:'défense jamais relevée' };
  const total = d.cout.reduce((a, x) => a + (x || 0), 0);
  return total > 0 ? { ok:false, connu:true, court:'−' + fmtCourt(total), long:`manque ${fmtCourt(total)}${d.payable ? ', payable' : ''}` } : { ok:true, connu:true, court:'✓', long:'modèle tenu' };
}
function defCarte(p){
  /* Une ligne par planète, au format d'Empire et des onglets d'Aujourd'hui
     (ENH-279) : repliée, elle dit si le modèle tient et ce qui manque ; le
     chiffre dit qu'un manque se paie maintenant avec son stock. */
  const tete = '';
  const ligne = (resume, corps, n, crit) => lignePlanete({p, cle:'def', resume, n, crit, corps});
  const menus = `<div class="grid">
      <div class="f"><span>Modèle</span>${defPicker(p.defModele && DEF_MODELES[p.defModele] ? p.defModele : '', p.id)}</div>
      <label class="f">Palier<select data-def="palier" data-dp="${p.id}"><option value="">Comme l'empire</option>${defPalierOpts(p.defPalier, true)}</select></label>
    </div>`;
  const d = defPlan(p);
  if(!d) return ligne('jamais relevée', `${tete}${menus}<p class="note">Défense jamais relevée ici : ouvre la page Défense de cette planète dans le jeu, ou clique Actualiser. Tant qu'elle est inconnue, annoncer un manque reviendrait à faire reconstruire ce qui est déjà au sol.</p>`, 0);
  const exces = d.lignes.filter(l=>l.exces > 0), hors = d.lignes.filter(l=>l.hors), bloques = d.lignes.filter(l=>l.req);
  const enFile = d.lignes.some(l=>l.file > 0);
  const manque = d.cout.some(x=>x > 0), total = d.cout.reduce((a, x) => a + (x || 0), 0);
  const resume = !manque ? 'tenu' : `manque ${fmtCourt(total)}${d.payable ? ' · payable' : ''}`;
  return ligne(resume, `${tete}${menus}
    <p class="note">${defPalierDe(p)==='off' ? 'Pas de défense voulue ici : ni manque, ni pack quand un hangar déborde.' : `${esc(d.nom)} · ${d.palier} ${esc(DEF[d.ancre].p)}`}${defPalierDe(p)==='fill' ? (d.lignes.some(l=>l.k===d.ancre && l.n + l.file > 0) ? ' déjà au sol' : ' : rien à compléter, le plus petit palier sert de départ') : ''}</p>
    ${p.defModele ? `<p class="note mono">${defRecetteHtml(defModele(d.modele))}</p>` : ''}
    ${d.plancherGap ? `<p class="pill warn">Sous le plancher de ton profil (${fmt(d.plancher)} ${esc(DEF[d.ancre].p)}) : ses cartes passent avant celles du palier.</p>` : ''}
    <div class="tbl-wrap"><table><thead><tr><th>Pièce</th><th class="n">Au sol</th>${enFile ? '<th class="n">En file</th>' : ''}<th class="n">Cible</th><th class="n">Manque</th><th>Coût du manque</th></tr></thead><tbody>
      ${d.lignes.map(l=>`<tr><td>${esc(DEF[l.k].n)}</td><td class="n">${fmt(l.n)}</td>${enFile ? `<td class="n">${l.file ? fmt(l.file) : '—'}</td>` : ''}<td class="n">${l.hors ? '<span class="note">hors modèle</span>' : fmt(l.cible)}</td><td class="n">${l.manque ? fmt(l.manque) : l.exces ? `<span class="note">+${fmt(l.exces)}</span>` : '—'}</td><td>${l.manque ? costHtml(l.cout) : ''}</td></tr>`).join('')}
    </tbody></table></div>
    <div class="row gap-2 mt-2">${d.cout.some(x=>x > 0)
      ? `<span class="pill ${d.payable ? 'good' : 'warn'}">${d.payable ? 'Payable avec son stock' : 'Plus que son stock'}</span>${costHtml(d.cout)}`
      : `<span class="pill good">Le modèle est tenu</span>`}</div>
    ${exces.length ? `<p class="note">Au-dessus du modèle, et ça compte quand même : ${exces.map(l=>`${fmt(l.exces)} ${esc(DEF[l.k].p)}`).join(', ')}.</p>` : ''}
    ${hors.length ? `<p class="note">Hors modèle, au sol et compté, mais jamais redemandé : ${hors.map(l=>`${fmt(l.n + l.file)} ${esc(l.n + l.file > 1 ? DEF[l.k].p : DEF[l.k].o)}`).join(', ')}.</p>` : ''}
    ${bloques.length ? `<p class="pill warn mt-2">Pas encore débloqué, aucune carte en attendant : ${bloques.map(l=>esc(defBloqueTexte(l))).join(' · ')}</p>` : ''}
    ${defPalierDe(p)==='off' ? '' : siloHtml(p)}
`, manque && d.payable ? 1 : 0, !!d.plancherGap && manque && d.payable);
}
/* ENH-621 : le silo et ses missiles d'interception, une ligne sous le
   modèle. Les missiles ne sont pas des pièces du modèle : ils ne tirent sur
   aucune flotte, ils arrêtent les missiles interplanétaires. */
function siloHtml(p){
  const niveau = num(p.b && p.b.silo, 0), vise = siloVise(p), m = missilesAuSol(p), im = interceptionsManquantes(p);
  const silo = `Silo de missiles ${niveau}${niveau < vise ? ` sur ${vise} visés` : ''}`;
  const mis = !m ? 'missiles jamais relevés (page Défense)'
    : niveau < 2 ? 'aucun missile d\'interception possible sous le niveau 2'
    : `${fmt(m.abm)} missile${m.abm > 1 ? 's' : ''} d'interception sur ${fmt(im ? im.places : niveau * SILO_PLACES)} places${im && im.file ? `, ${fmt(im.file)} en file` : ''}${m.ipm ? `, ${fmt(m.ipm)} interplanétaire${m.ipm > 1 ? 's' : ''}` : ''}`;
  const ok = niveau >= vise && im && im.manque === 0;
  return `<p class="note mt-2"><span class="pill ${ok ? 'good' : 'warn'}">${esc(silo)}</span> ${esc(mis)}.</p>`;
}
export const VIEWS_DEFENSE = {
/* ENH-462 : le modèle se règle ici, une fois pour tout l'empire, en tête de
   l'onglet ; chaque planète dit ensuite ce qu'il lui manque pour le tenir, et
   peut en prendre un autre. Les Réglages n'ont plus d'onglet Défense. */
defense(){
  const s = S.settings, anc = defAncre(defRatio(s.defModele) || {});
  return `<section class="panel">
    ${carteHtml('def:modele', `Modèle de défense ${infoBulle(`Le modèle donne la proportion entre les pièces, le palier la taille. Rien ne se construit ici, et le plan du jour garde son propre budget : la moitié d'une nuit de production, de quoi rendre le pillage non rentable.${!defModele(s.defModele).perso ? `<br>Source : <a href="${DEF_SOURCE}" target="_blank" rel="noopener noreferrer">wiki OGame, Defense Build Strategies</a>` : ''}`)}`, `
      <div class="grid">
        <div class="f"><span>Modèle</span>${defPicker(s.defModele)}</div>
        <label class="f"><span>Palier visé ${infoBulle(`En ${esc(DEF[defAncre(defRatio(s.defModele) || {})].p)}. « Compléter » part de ce que la planète a déjà.`)}</span><select id="sDefP" data-def="palier">${defPalierOpts(s.defPalier)}</select></label>
        ${(()=>{ const st = S.profil.set ? PROFILS.styles[S.profil.style] : null; if(!st || st.plancher == null) return '';
          const v = s.defPlancher == null ? '' : String(s.defPlancher);
          return `<label class="f"><span>Plancher ${infoBulle(`En packs du modèle. Profil ${esc(st.n)} : tant que le palier n'est pas atteint, ses cartes passent d'abord.`)}</span><select id="sDefF" data-def="plancher"><option value="" ${v===''?'selected':''}>Comme le profil (${st.plancher})</option>${DEF_PLANCHERS.map(x=>`<option value="${x}" ${v===String(x)?'selected':''}>${x === 0 ? 'Aucun' : x}</option>`).join('')}</select></label>`; })()}
        <label class="f"><span>Durée max d'une carte ${infoBulle(`Au-delà, le reste sort sur la carte suivante.`)}</span><select id="sDefD" data-def="duree">${DEF_DUREES.map(x=>`<option value="${x}" ${num(s.defDuree,4)===x?'selected':''}>${x} h de chantier</option>`).join('')}</select></label>
      </div>
      ${defModeleCarte(s.defModele, {sansSource:true})}
      ${s.defModele === 'perso' ? `<div class="grid tight">${DEF_RATIO.map(k=>`<label class="f">${esc(DEF[k].n)}<input id="sDefR-${k}" type="number" min="0" step="1" data-def="${k}" value="${num(S.settings.defPerso[k])}"></label>`).join('')}</div>
      <p class="note">Combien de pièces par lanceur de plasma. Les deux boucliers restent hors modèle.</p>` : ''}
      ${S.profil.set && s.defModele === (PROFILS.styles[S.profil.style] || {}).defense
        ? `<p class="note">Posé par ton profil (<b>${esc(PROFILS.styles[S.profil.style].n)}</b>). En choisir un autre ici le détache du profil : refaire le questionnaire ne le remettra plus.</p>` : ''}
`, {pliable:true, note:` <span class="note">${esc(DEF_MODELES[s.defModele].n)} · ${s.defPalier === 'fill' ? 'compléter l\'existant' : `${s.defPalier} ${esc(DEF[anc].p)}`}</span>`})}
    ${secuCard()}
    ${phalangesHtml()}
    ${meteoFiltre() ? planetesEnOrdre().filter(p=>meteoVoit(p.id)).map(p=>defCarte(p)).join('') : defPlanetes()}
  </section>`;
},
};
/**
 * ENH-635 — qui te voit à la phalange : pour chaque planète, les lunes
 * ennemies dont la phalange porte jusqu'à elle. Le niveau est supposé (aucune
 * API ne le dit) ; le lien ouvre la Galaxie au système de la lune, la sonde
 * reste le clic du joueur. Rien sans univers lu.
 * @returns {string}
 */
function phalangesHtml(){
  if(!API || !Array.isArray(API.planets) || !API.planets.length) return '';
  const vues = planetesEnOrdre().map(p => ({p, v: planeteVue(p)})).filter(x => x.v.vue);
  const ligne = ({p, v}) => gabRemede({objet:`<b>${esc(p.name)}</b> <span class="note">${esc(p.coords || '')}</span>`,
    faits:v.par.map(l => `<span>${esc(l.nom)} · lune ${coordLink(l.coords)} · ${l.distance ? `${fmtLigne(l.distance)} système${l.distance > 1 ? 's' : ''}` : 'même système'} · ${l.suppose ? `phalange supposée niveau ${l.niveau}, espionne la lune pour savoir` : `phalange niveau ${l.niveau}`}</span>`).join('')});
  const corps = vues.length
    ? `<ul class="advice cartes"><li${gabNiv('warn')}>${gabCarte({sev:'warn', sur:'Phalange ennemie', titre:`${vues.length} planète${vues.length > 1 ? 's' : ''} vue${vues.length > 1 ? 's' : ''}`,
        remedes:vues.map(ligne).concat(`<p class="note">Une flotte qui part d'une planète vue, ou y revient, se lit à la phalange ; une flotte qui part de la lune, non.</p>`)})}</li></ul>`
    : '<p class="note">Aucune lune ennemie à portée de phalange d\'une de tes planètes (niveau supposé, univers publié).</p>';
  return `<details class="card"${fold('phalange', false)}><summary data-fold="phalange">Qui te voit à la phalange <span class="note">${vues.length}</span></summary>${corps}</details>`;
}

/** Onglet Défense › Sécurité et mise à l'abri : coffres-forts, jours du rappel, seuil du soir (ENH-462). */
export function secuCard(){
  const c = secu(), J = ['dim.','lun.','mar.','mer.','jeu.','ven.','sam.'];
  return carteHtml('def:abri', `Sécurité et mise à l'abri ${infoBulle('Les jours cochés, à l\'allumage du mode nuit, l\'icône du Copilote affiche « FS » jusqu\'à ce que tu cliques Vu sur « Ce soir », dans Plan. Jusqu\'au réveil, seule une attaque ou une version instable passe devant. Aucune notification. Le réveil est la fin de ta nuit (Réglages › Ma journée).')}`, `
    <p class="note">Coffres-forts : les planètes où mettre ta flotte à l'abri. Le plan choisit le plus proche, même galaxie d'abord, jamais un coffre-fort attaqué.</p>
    <div class="chips">${planetesEnOrdre().filter(p=>meteoVoit(p.id)).map(p=>`<label class="chip"><input type="checkbox" data-secu-vault="${esc(p.id)}" ${c.vaults.includes(p.id)?'checked':''}> ${esc(p.name)} <span class="note">${esc(p.coords||'')}</span></label>`).join('')}</div>
    <div class="chips mt-2">${[1,2,3,4,5,6,0].map(j=>`<label class="chip"><input type="checkbox" data-secu-jour="${j}" ${c.jours.includes(j)?'checked':''}> ${J[j]}</label>`).join('')}</div>
    <label class="note row gap-1 mt-2">Le soir, une planète ne se met à l'abri que si sa soute emporte au moins <input type="number" step="1" min="0" max="168" data-abri-heures value="${esc(abriReglages().heures)}" class="court"> h de sa production${infoBulle(`<p class="note">En dessous, le vol immobilise la flotte et brûle du deutérium pour presque rien. Jamais moins de ${esc(fmt(abriReglages().minimum))} ressources. Face à une attaque, tout compte : pas de minimum. Vide : la valeur du fichier des règles.</p>`)}</label>`, {pliable:true});
}
/** La même recette, chaque abréviation dans un <abbr> qui dit son nom et son prix. */
export function defRecetteHtml(m, o){
  const d = defRecette(m, o);
  if(!d) return o && o.per === 'PL' ? '' : 'Aucune pièce';
  const u = k => `<abbr title="${esc(defUniteTitre(k))}">${DEF_ABR[k][0]}</abbr>`;
  return `Pour ${nf1.format(d.q)} ${u(d.ancre)} : ${d.items.length ? d.items.map(i=>`${nf1.format(i.n)} ${u(i.k)}`).join(' / ') : 'rien d\'autre'}`;
}
/** « Artillerie laser lourde : 6 000 M / 2 000 C » — les ressources nulles se taisent. */
export function defUniteTitre(k){
  return `${DEF_ABR[k][1]} : ${DEF[k].c.map((x,i)=>x > 0 ? `${nf.format(x)} ${'MCD'[i]}` : '').filter(Boolean).join(' / ')}`;
}
/** La carte du modèle choisi : la recette, sa version à 1 PL, le pack, la source. */
export function defModeleCarte(k, o = {}){
  const m = defModele(k), a = defAncreRecette(m), parPL = !(a === 'pt' && m.r.pt === 1) ? defRecetteHtml(m, {per:'PL'}) : '';
  const c = packCost(m);
  return `<div class="defmod" id="defModCarte" data-k="${esc(k)}">
      <p><b>${esc(m.n)}</b></p>
      <p class="mono">${defRecetteHtml(m)}</p>
      ${parPL ? `<p class="note mono">${parPL}</p>` : ''}
      <p class="note">Un pack : <span class="mono"><span class="c-m">${fmtCourt(c[0])} M</span> / <span class="c-c">${fmtCourt(c[1])} C</span> / <span class="c-d">${fmtCourt(c[2])} D</span></span></p>
      ${o.sansSource && !m.perso ? '' : `<p class="note">${m.perso ? 'Ton propre ratio, saisi ci-dessous.' : `Source : <a href="${DEF_SOURCE}" target="_blank" rel="noopener noreferrer">wiki OGame, Defense Build Strategies</a>`}</p>`}
    </div>`;
}
/**
 * Le sélecteur de modèle : un volet qui liste chaque modèle avec sa recette et
 * son pack sous le nom. Un <select> ne sait pas écrire deux lignes par option,
 * d'où ces boutons. `dp` vide = le réglage global ; sinon la planète, qui
 * garde son choix « Comme l'empire ».
 * @param {string} actuel la clé choisie, '' pour « Comme l'empire »
 * @param {string} [dp] l'id de la planète
 */
export function defPicker(actuel, dp){
  const opt = (k, nom, ligne) => `<button type="button" class="defopt" data-defpick="${esc(k)}"${dp ? ` data-dp="${esc(dp)}"` : ''} aria-pressed="${actuel === k}">
      <b>${esc(nom)}</b>${ligne ? `<span class="note" title="${esc(ligne)}" data-defligne="${esc(k)}">${esc(ligne)}</span>` : ''}</button>`;
  const nom = actuel ? (DEF_MODELES[actuel] || {}).n : "Comme l'empire";
  return `<details class="defpick"><summary>${esc(nom || '')}</summary><div class="defopts">
      ${dp ? opt('', "Comme l'empire", '') : ''}
      ${Object.keys(DEF_MODELES).map(k=>opt(k, DEF_MODELES[k].n, defLigne(defModele(k)))).join('')}
    </div></details>`;
}
/** Le ratio perso a changé sous les doigts du joueur : la carte et la ligne
    du menu suivent sans redessiner la vue, pour ne pas lui voler le focus. */
export function defPersoLive(){
  const carte = document.getElementById('defModCarte');
  if(carte && carte.dataset.k === 'perso') carte.outerHTML = defModeleCarte('perso');
  const ligne = defLigne(defModele('perso'));
  document.querySelectorAll('[data-defligne="perso"]').forEach(el=>{ el.textContent = ligne; el.title = ligne; });
}
