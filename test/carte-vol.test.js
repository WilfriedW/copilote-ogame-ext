/* La carte de flotte de Maintenant en une ligne (maquette B) : la charge et
   la destination dans le titre, la raison et les heures sur toute la largeur,
   le détail (pastilles, vitesses) derrière le ⓘ. La planète de départ est
   déjà la ligne qui porte la carte. ENH-325 (accord de Wilfried du
   2026-12-02) : la même carte au gabarit A ; le fond ne change pas, les
   classes si. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, JOUR, lu }) => {
  const W = ['S', 'actHtml', 'fleetUrl'];
  const charge = () => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = JOUR; });
    return loadApp(s, JOUR, W);
  };
  const RAPATRIE = { kind: 'transfer', q: 'Flotte · Colonie', what: 'Rapatrier vers Planète mère : 0 M, 0 C, 46 707 D',
    why: 'Deutérium : pour Nanites 3 sur Planète mère. 2 grands transporteurs déjà sur place · mission Transporter · arrivée vers 10:36',
    p: 1, dest: '1:142:8', mission: 3, ships: { lc: 2 }, res: [0, 0, 46707], dur: 1284, end: JOUR + 1284e3, titre: 'Rapatrier · Transporter' };
  /** La face de la carte : tout sauf le repli du ⓘ. */
  const face = h => h.replace(/<div class="why"[\s\S]*<\/div><\/li>$/, '</li>');

  t('Carte de vol : la charge arrondie vers le bas et la destination font le titre, l\'exact au survol', () => {
    const h = lu(charge().actHtml(RAPATRIE, true));
    assert.match(h, /<div class="c-titre"><span class="c-d" title="46\s707">46 k deut<\/span> <span class="c-vers"><span class="fleche"[^>]*>→<\/span> <span class="ptag"[^>]*>Planète mère<\/span><\/span><\/div>/, h);
  });

  t('Carte de vol : la seconde ligne dit pour quoi et l\'arrivée, sans répéter le départ ni le vol', () => {
    const but = Object.assign({ but: 'Pour Nanites 3' }, RAPATRIE);
    const h = face(lu(charge().actHtml(but, true)));
    assert.match(h, /<div class="c-sous">Pour Nanites 3 · arrive \d\d:\d\d\u00a0<button class="i"/, h);
    assert.ok(!/>Colonie<|2 GT|carburant|retour|1:142:8</i.test(h.replace(/^<li[^>]*>/, '')), 'ni départ, ni flotte, ni retour, ni coordonnées : ' + h);
    assert.match(face(lu(charge().actHtml(RAPATRIE, true))), /<div class="c-sous">Deutérium : pour Nanites 3 sur Planète mère · arrive/, 'sans but, la première phrase de la raison');
  });

  t('Carte de vol : le ⓘ range flotte, retour et carburant en colonnes, sans redire la raison', () => {
    const a = Object.assign({}, RAPATRIE, { but: 'Pour Nanites 3', detail: [['Payable sans envoi', 'vendredi 03:54'], ['Ta cible', 'niveau 12']] });
    const h = lu(charge().actHtml(a, true)), why = h.slice(h.indexOf('<div class="why"'));
    assert.match(why, /<dl class="c-cols"><div><dt>Payable sans envoi<\/dt><dd>Vendredi 03:54<\/dd><\/div><div><dt>Ta cible<\/dt><dd>Niveau 12<\/dd><\/div><div><dt>Flotte<\/dt><dd>2 GT<\/dd><\/div><div><dt>Retour<\/dt><dd>\d\d:\d\d<\/dd><\/div><div><dt>Carburant<\/dt><dd><span class="c-d">\d+ deut<\/span><\/dd><\/div><\/dl>/, why);
    assert.ok(!/déjà sur place/.test(why), 'la phrase ne revient pas : ' + why);
    assert.match(lu(charge().actHtml(Object.assign({}, a, { note: 'le hangar débordera.' }), true)), /<p>Le hangar débordera\.<\/p>/, 'un avertissement, lui, reste');
  });

  t('Carte de vol : quand le lien prépare l\'envoi, rien à recopier ni à comparer', () => {
    const g = charge();
    g.S.planets.forEach((p, i) => { p.gid = 33601 + i; });
    g.S.host = 's199-fr.ogame.gameforge.com';
    if (!g.fleetUrl(RAPATRIE)) throw new Error('préalable : un lien vers la page Flotte');
    assert.ok(!/À recopier|Selon la vitesse/.test(g.actHtml(RAPATRIE, true)));
  });

  t('Carte de vol : pastilles et vitesses derrière le ⓘ, pas sur la face', () => {
    const h = lu(charge().actHtml(RAPATRIE, true));
    assert.ok(!/À recopier|Selon la vitesse/.test(face(h)), face(h));
    const why = h.slice(h.indexOf('<div class="why"'));
    assert.match(why, /À recopier/);
    assert.ok(why.includes('46707'), 'la valeur exacte reste copiable');
    assert.match(why, /Selon la vitesse/);
  });

  t('Carte de vol : un Stationner à vide nomme ses vaisseaux, sa suite, et pas de retour', () => {
    const a = { kind: 'transfer', q: 'Flotte · Planète mère', what: 'Envoie 3 grands transporteurs vers Colonie', why: 'Métal : hangar plein. À vide.',
      p: 0, dest: '1:142:6', mission: 4, ships: { lc: 3 }, dur: 600, end: JOUR + 600e3, titre: 'Envoyer à vide · Stationner',
      suite: 'Puis, depuis Colonie : Transporter 1 M vers Planète mère.' };
    const h = face(lu(charge().actHtml(a, true)));
    assert.match(h, /<div class="c-titre">3 GT <span class="c-vers"><span class="fleche"[^>]*>→<\/span> <span class="ptag"[^>]*>Colonie<\/span>/, h);
    assert.match(h, /Puis, depuis Colonie : Transporter 1 M vers Planète mère\./);
    assert.ok(!/retour \d/.test(h), h);
  });

  t('ENH-705 : sous un titre de colonne, le jour s\'écrit en entier', () => {
    const g = loadApp(fixtureState(), JOUR, ['jourEnClair', 'formatTime']);
    const loin = JOUR + 3 * 864e5;
    assert.match(g.formatTime(loin), /^[a-z]{3}\. \d\d:\d\d$/, 'préalable : abrégé ailleurs');
    assert.match(g.jourEnClair(loin), /^(lun|mar|mercre|jeu|vendre|same)di \d\d:\d\d$|^dimanche \d\d:\d\d$/);
    assert.equal(g.jourEnClair(JOUR), g.formatTime(JOUR), 'le jour même, l\'heure seule');
  });
};
