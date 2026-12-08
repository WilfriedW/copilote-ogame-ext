/* ENH-324 : la revue des cartes (2026-12-02) a retenu trois gabarits communs
   — A Action, B Constat, C Ligne d'état — et les Alertes passent les
   premières dessus. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR, lu }) => {
  /* ENH-419 : plus d'onglet Ressources en trop ; ses cartes se dessinent une à une (surplusCarte). */
  const plafondsHtml = (g, plan) => ({html: g.surplusListe(plan).map(x => g.surplusCarte(x)).join('')});
  const W = ['S', 'simulateDay', 'conseilsHtml', 'conseilLignes', 'conseilAFaire', 'gabCarte', 'gabRemede', 'gabLigne', 'gabPuces', 'gabNiv', 'ignKey', 'conseilHtml', 'surplusCarte', 'volEnCours', 'HANGARS', 'aFaire', 'formatTime', 'surplusListe', 'colorieTexte', 'PLANET_COLORS', 'copyChips'];
  const charge = modifier => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = SOIR; });
    s.planets[1].stock = { m: 0, c: 0, d: 0, at: SOIR };
    if (modifier) modifier(s);
    return loadApp(s, SOIR, W);
  };
  const lis = h => lu(h).match(/<li[^>]*>(?:(?!<\/li>)[\s\S])*<\/li>/g) || [];

  t('ENH-324 : le gabarit dit le niveau au liseré et d\'un mot, boutons en haut à droite', () => {
    const g = charge();
    assert.equal(g.gabNiv('bad'), ' data-niv="bad"');
    assert.equal(g.gabNiv('autre'), '', 'un niveau inconnu ne colore rien');
    const h = g.gabCarte({ sev: 'warn', sur: 'Stock', titre: 'Cristal plein', faits: '96 %', boutons: '<button>Ignorer</button>',
      remedes: [g.gabRemede({ objet: 'Hangar de cristal 12', faits: g.gabPuces([2.05e6, 1.02e6, 0]), bouton: '<b>Ouvrir</b>' })] });
    assert.match(h, /^<div class="c-tete"><span class="c-sur"><span class="pill warn">Important<\/span> Stock<\/span><span class="c-bt"><button>Ignorer<\/button><\/span><\/div>/);
    assert.match(h, /<div class="c-titre">Cristal plein<\/div><div class="c-faits">96 %<\/div><div class="c-rem">/);
    assert.match(h, /<span class="c-objet">Hangar de cristal 12<span class="c-faits"><span class="puces"><span class="c-m">M 2,05 M<\/span><span class="c-c">C 1,02 M<\/span><\/span><\/span><\/span><b>Ouvrir<\/b><\/div>$/,
      'remède à plat, ressource nulle tue, bouton sur sa ligne');
    assert.equal(g.gabPuces([0, 0, 0]), '');
    assert.match(g.gabLigne({ nom: 'Fusion magmatique 7', echeance: 'demain 00:37' }), /^<div class="c-ligne"><span class="c-nom">Fusion magmatique 7<\/span><span class="c-ech">demain 00:37<\/span><\/div>$/);
  });

  t('ENH-324 : chaque conseil des Alertes suit le gabarit B, « Pour info » le gabarit C', () => {
    const g = charge();
    const plan = g.simulateDay(), toutes = g.conseilLignes(plan);
    const h = g.conseilsHtml(plan), l = lis(h);
    assert.ok(toutes.some(x => x.action), 'préalable : un conseil avec un remède');
    assert.ok(toutes.some(x => !g.conseilAFaire(x)), 'préalable : une ligne pour info');
    assert.equal(l.length, toutes.length);
    assert.ok(/<ul class="advice cartes"/.test(h), 'la liste prend les gabarits');
    for (const x of toutes) {
      const li = l.find(y => y.includes(`data-ign="${x.regle ? g.ignKey(x).replace(/"/g, '&quot;') : ''}`)) || l.find(y => y.includes(x.what));
      assert.ok(li, x.what);
      assert.ok(li.includes(` data-niv="${x.sev}"`), x.what + ' : le liseré');
      assert.ok(!/^<li[^>]*><span class="pill/.test(li), x.what + ' : plus de pastille de niveau en colonne');
      if (x.regle) assert.match(li, /<span class="c-bt">[^]*data-ign=/, x.what + ' : Ignorer en haut à droite');
      if (g.conseilAFaire(x)) {
        assert.ok(li.includes('<div class="c-titre">'), x.what + ' : un titre');
        if (x.action) assert.match(li, /<div class="c-rem">[^]*<span class="c-objet"><b>/, x.what + ' : le remède à plat');
      } else {
        assert.ok(li.includes('<div class="c-ligne">'), x.what + ' : une ligne');
        assert.ok(!li.includes('<div class="c-titre">'), x.what + ' : pas de titre de carte');
      }
    }
  });

  t('ENH-324 : un conseil à faire : liseré, raison d\'une phrase, remède à plat avec son coût', () => {
    const g = charge(s => { s.planets[0].stock = { m: 9e7, c: 9e7, d: 9e7, at: SOIR }; });
    const l = { sev: 'warn', niveau: 'important', domaine: 'installations', regle: 'INST_QUEUE_EMPTY', pid: g.S.planets[0].id,
      what: 'File de construction vide', why: 'Rien ne se construit ici. Le plan propose Usine de robots 7.', action: 'Usine de robots 7', cost: [25600, 7680, 0] };
    assert.ok(g.conseilAFaire(l), 'préalable : à faire');
    const li = lu(g.conseilHtml(l, false));
    assert.ok(li.includes(' data-niv="warn"'), 'le liseré');
    assert.match(li, /<span class="c-sur"><span class="pill warn">Important<\/span> Installations<button class="i"/, 'niveau d\'un mot, domaine, ⓘ');
    assert.match(li, /<span class="c-bt"><button[^>]*data-ign="INST_QUEUE_EMPTY/, 'Ignorer en haut à droite');
    assert.match(li, /<div class="c-titre">File de construction vide<\/div><div class="c-faits">Rien ne se construit ici\.<\/div>/, 'la raison en une phrase');
    assert.match(li, /<div class="c-rem">[^]*<b>Usine de robots 7<\/b><span class="c-faits"><span class="puces"><span class="c-m">M 25.600<\/span><span class="c-c">C 7.680<\/span><\/span> <span class="note">payable maintenant<\/span>/, 'le remède et son coût');
    assert.match(li, /<div class="why"[^>]*hidden><p>Le plan propose Usine de robots 7\.<\/p><\/div><\/li>$/, 'la suite dans le ⓘ');
  });

  t('ENH-324 : la raison d\'un conseil tient en une phrase, la suite dans le ⓘ', () => {
    const g = charge();
    const plan = g.simulateDay();
    const x = g.conseilLignes(plan).find(y => g.conseilAFaire(y) && /\.\s+\S/.test(y.why || ''));
    if (!x) return; // le décor n'a pas de raison en deux phrases : rien à vérifier
    const li = lis(g.conseilsHtml(plan)).find(y => y.includes(x.what));
    assert.match(li, /<div class="c-faits">[^<]+<\/div>/, 'une phrase sur la carte');
    assert.match(li, /<div class="why"[^>]* hidden>/, 'la suite repliée');
  });

  /* ENH-419 : la liste a disparu, chaque carte se dessine seule (surplusCarte). */
  t('ENH-326 : une ressource au plafond n\'a plus de phrase d\'en-tête, et suit le gabarit B', () => {
    const g = charge(s => { Object.assign(s.planets[0].b, { metal: 20, solar: 1, smetal: 0 }); s.planets[0].stock = { m: 9e9, c: 0, d: 0, at: SOIR }; });
    const h = lu(plafondsHtml(g, g.simulateDay()).html);
    assert.ok(h.includes('Métal au plafond'), 'préalable : une entrée');
    assert.ok(!/la production s'arrête/.test(h), 'la phrase d\'en-tête est partie');
    assert.match(h, /^<li data-niv="[a-z]+"><div class="c-tete">/);
  });

  t('ENH-327 : une flotte en vol tient en une ligne, les planètes du joueur à leur couleur', () => {
    const g = charge();
    const mere = g.S.planets[0];
    const h = lu(g.volEnCours({ mission: 3, sens: 'aller', origine: { coords: mere.coords }, cible: { coords: '9:9:9', nom: 'Ailleurs' }, arrivee: SOIR + 3600e3, vaisseaux: { lc: 2 } }));
    assert.match(h, /^<li><div class="c-ligne"><span class="c-nom">Transport · <span class="ptag"[^>]*>[^<]+<\/span> → Ailleurs<button class="i"/, h);
    assert.match(h, /<span class="c-ech">\d\d:\d\d<\/span>/, 'l\'arrivée à droite');
    assert.match(h, /<div class="why"[^>]*hidden><p>[^<]*Vaisseaux/, 'le détail dans le ⓘ');
  });

  /* ENH-335 (choix de Wilfried, 2026-12-02 : « la carte suit ce que je
     lance ») : un chantier déjà lancé qui répond au constat le sert ; la
     carte dit « en cours » et sa fin, comme Maintenant, et ne compte plus. */
  const FIN = SOIR + 3 * 3600e3;
  const lance = (k, extra) => charge(s => { if (extra) extra(s); s.timers = (s.timers || []).concat([{ id: 'enc', kind: 'b', k, lvl: (s.planets[0].b[k] || 0) + 1, pid: s.planets[0].id, end: FIN, done: false, at: SOIR }]); });

  t('ENH-335 : un conseil dont le chantier est lancé passe en cours, avec sa fin', () => {
    const g = lance('solar');
    const plan = g.simulateDay(), c = plan.constats.find(x => x.regle === 'RES_ENERGY_NEGATIVE');
    assert.ok(c, 'préalable : l\'énergie manque sur la mère');
    assert.ok(c.enCours && /olaire/.test(c.enCours.what), 'la centrale lancée sert le constat : ' + JSON.stringify(c.enCours));
    assert.equal(c.enCours.end, FIN);
    const l = g.conseilLignes(plan).find(x => x.regle === 'RES_ENERGY_NEGATIVE');
    assert.ok(l && !g.conseilAFaire(l), 'il ne compte plus');
    assert.ok(!g.aFaire(plan).alertes.some(x => x.regle === 'RES_ENERGY_NEGATIVE' && x.aFaire), 'ni dans les onglets ni dans la météo');
    const li = lis(g.conseilsHtml(plan)).find(y => y.includes('class="en-cours"'));
    assert.ok(li, 'une ligne en cours');
    assert.match(li, /<div class="c-ligne"><span class="c-nom"><span class="pill good">En cours<\/span> [^<]*olaire[^<]*<span class="note">· [^<]*énergie/i, li.slice(0, 400));
    assert.ok(li.includes(`<span class="c-ech">fin ${g.formatTime(FIN)}</span>`), 'la fin à droite');
    const ro = plan.constats.find(x => x.regle === 'INST_ROBOTS_TARGET');
    assert.ok(ro && !ro.enCours, 'un autre bâtiment en cours ne sert pas les robots');
  });

  t('ENH-335 : sans chantier lancé, rien ne passe en cours', () => {
    const plan = charge().simulateDay();
    assert.ok(!plan.constats.some(x => x.enCours));
  });

  t('ENH-335 : le hangar en construction se lit sous sa ressource en trop', () => {
    const plein = s => { Object.assign(s.planets[0].b, { metal: 20, solar: 1, smetal: 0 }); s.planets[0].stock = { m: 9e9, c: 0, d: 0, at: SOIR }; };
    const g = lance('smetal', plein);
    const h = lu(plafondsHtml(g, g.simulateDay()).html);
    assert.ok(h.includes('Métal au plafond'), 'préalable : une entrée');
    assert.match(h, /<div class="c-ligne"><span class="c-nom"><span class="pill good">En cours<\/span> [^<]*Hangar de métal 1<\/span><span class="c-ech">fin [^<]*\d\d:\d\d<\/span><\/div>/, h.slice(0, 1500));
    const sans = charge(plein);
    assert.ok(!lu(plafondsHtml(sans, sans.simulateDay()).html).includes('pill good">En cours'), 'sans chantier, pas de ligne en cours');
  });

  /* Wilfried (2026-12-02, capture de D 90 13) : « Agrandir : Hangar de
     cristal 11 » proposé avec Ouvrir quand la planète n'a que 17 k de métal
     pour un hangar qui en coûte 1 M. Pas payable, il n'est plus un remède :
     une ligne « Plus tard » dit ce qui manque, sans bouton. */
  t('Ressources en trop : un hangar que le stock ne paie pas n\'est pas proposé', () => {
    const avec = m => charge(s => { Object.assign(s.planets[0].b, { crystal: 20, solar: 1, scrystal: 10 }); s.planets[0].stock = { m, c: 9e9, d: 0, at: SOIR };
      s.__win = { __surplusLog: [1, 2, 3, 4, 5].map(i => ({ pid: s.planets[0].id, k: 1, d: SOIR - i * 7200e3, f: SOIR - i * 7200e3 + 600e3 })) }; });
    const g = avec(0), x = g.surplusListe(g.simulateDay()).find(y => y.k === 1);
    assert.ok(x, 'préalable : le cristal déborde');
    assert.ok(!x.solutions.some(y => y.type === 'hangar'), 'le hangar n\'est pas un remède : ' + x.solutions.map(y => y.type));
    const h = lu(plafondsHtml(g, g.simulateDay()).html);
    assert.ok(!/c-verbe">Agrandir/.test(h), 'pas d\'Agrandir avec Ouvrir');
    assert.match(h, /<div class="c-ligne"><span class="c-nom"><span class="pill info">Plus tard<\/span> Hangar de cristal 11 <span class="note">il manque<\/span> <span class="puces"><span class="c-m">M [^<]+<\/span><\/span><\/span><\/div>/, 'ce qui manque, sans bouton');
    const r = avec(9e9), y = r.surplusListe(r.simulateDay()).find(z => z.k === 1);
    assert.ok(y.solutions.some(z => z.type === 'hangar') && !y.hangarPlusTard, 'payable, il reste proposé');
  });

  /* ENH-339 (choix de Wilfried, 2026-12-02) : huit couleurs de planète, sans
     cyan, vert ni gris ; chaque nom de planète et chaque montant de ressource
     du texte à sa couleur. */
  t('ENH-339 : noms de planète et montants de ressource trouvés dans le texte', () => {
    const g = charge(s => { s.planets.push(Object.assign({}, s.planets[1], { id: 'c13', name: 'C 90 13' }), Object.assign({}, s.planets[1], { id: 'c1', name: 'C 90 1' })); });
    assert.equal(g.PLANET_COLORS, 8);
    const r = g.colorieTexte('De C 90 13 : 514 282 cristal · 21 588 métal, vers C 90 1 et Colonie (6 271 deutérium, 1,02 M deut)');
    assert.deepEqual(r.filter(x => x.planete).map(x => [x.planete, x.rang]), [['C 90 13', 2], ['C 90 1', 3], ['Colonie', 1]], 'le plus long d\'abord, chacun à son rang');
    assert.deepEqual(r.filter(x => x.res).map(x => x.res), ['514 282 cristal', '21 588 métal', '6 271 deutérium', '1,02 M deut']);
    assert.equal(g.colorieTexte('Planète mèreX et cristallin').length, 0, 'pas de morceau de mot');
  });

  t('ENH-339 : huit couleurs de planète dans la feuille et dans la page du jeu', () => {
    const fs = require('fs'), path = require('path');
    const css = fs.readFileSync(path.join(__dirname, '..', 'panel.css'), 'utf8'), cs = fs.readFileSync(path.join(__dirname, '..', 'content.js'), 'utf8');
    for (const src of [css, cs]) for (let i = 0; i < 8; i++) assert.ok(src.includes(`--p${i}:`), '--p' + i);
    assert.ok(!/--p\d:#(63e6a8|0b8a5a|74b9ff)/.test(css + cs), 'plus de vert ni de bleu cristal chez les planètes');
    assert.ok(css.includes('.ptag-t{color:var(--pc)'));
  });

  /* Wilfried (2026-12-02, capture du thème Arcade) : « Cristal 165 037 ·
     Deutérium 1 421 » d'une carte de flotte restait sans couleur. */
  t('ENH-339 : un montant écrit nom d\'abord se colore aussi, pas un niveau de mine', () => {
    const g = charge();
    assert.deepEqual(g.colorieTexte('Cristal 165 037 · Deutérium 1 421 · Métal 1,02 M').map(x => x.res), ['Cristal 165 037', 'Deutérium 1 421', 'Métal 1,02 M']);
    assert.equal(g.colorieTexte('La centrale avant Métal 28, Cristal 18').length, 0, 'un niveau n\'est pas un montant');
    const h = g.copyChips({ res: [0, 165037, 1421] });
    assert.match(h, /<button class="chip c-c"[^>]*>cristal <b>165037<\/b>/);
    assert.match(h, /<button class="chip c-d"[^>]*>deutérium <b>1421<\/b>/);
  });

  t('ENH-324 : le liseré de niveau et la grille à plat sont dans la feuille', () => {
    const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'panel.css'), 'utf8');
    for (const r of ['.advice.cartes>li{', '[data-niv=bad]', '[data-niv=warn]', '.c-tete{', '.c-bt{', '.c-rem{', '.c-ligne{', '.c-sur>.pill:first-child'])
      assert.ok(css.includes(r), r);
  });
};
