/* ENH-279 : un chiffre d'onglet, une pastille de météo ou le chiffre d'une
   planète dans Empire ne comptent que ce qui se fait maintenant. Ce qui n'a
   aucun geste possible reste affiché pour information. Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR, lu }) => {
  const pagePlan = require('./page-lue');
  const W = ['conseilUtile', 'surplusUtile', 'S', 'simulateDay', 'aFaire', 'surplusListe', 'surplusCarte', 'niveauSurplus', 'surplusAFaire', 'conseilAFaire', 'conseilFaisable',
    'conseilLignes', 'RESUMES', 'REFRESH', 'VIEWS', 'render', 'meteoElements',
    'domainColor', 'sansAction', 'constats', 'ignKey', 'securiteHtml', 'poseRappel', 'lignePlanete', 'uiNote', 'renderReleve', 'UI'];
  const H = 3600e3;
  const charge = (modifier, now) => {
    const s = fixtureState(), at = now == null ? SOIR : now;
    s.planets.forEach(p => { p.stock.at = at; });
    if (modifier) modifier(s);
    return loadApp(s, at, W);
  };
  /* La mère déborde de métal sans rien pouvoir en faire : pas de cristal ni de
     deutérium pour dépenser, une première fois au plafond (pas de hangar). La
     colonie, elle, va déborder et peut dépenser sur place. */
  const PLEINE = s => {
    Object.assign(s.planets[0].b, { metal: 20, solar: 1, smetal: 0 });
    s.planets[0].stock = { m: 9e9, c: 0, d: 0, at: SOIR };
    /* ENH-599 : un hangar de métal, tout en métal, serait son chantier
       d'attente ; le joueur l'a refusé (accord de Wilfried, 2026-12-16). */
    s.daily = Object.assign({}, s.daily, { no: Object.assign({}, (s.daily || {}).no, { 'b:mere:smetal': 1 }) });
  };
  /* La mère déborde de métal sans hangar, et sa prochaine mine coûte plus que
     sa capacité : agrandir le hangar se justifie. Le plan, lui, lui fait monter
     une centrale. La colonie ne peut que dépenser sur la file que le plan prend. */
  const HANGAR = s => {
    Object.assign(s.planets[0].b, { metal: 20, smetal: 0 });
    s.planets[0].stock = { m: 9e9, c: 3e5, d: 1e5, at: SOIR };
  };
  const ligneDe = (l, pid) => l.find(x => x.p.id === pid && x.k === 0);

  t('ENH-279 : une ressource au plafond sans solution descend en Conseil et ne compte pas', () => {
    const g = charge(PLEINE);
    const af = g.aFaire(g.simulateDay()), x = ligneDe(af.surplus, 'mere');
    assert.ok(x, 'préalable : la mère est au plafond');
    assert.equal(x.solutions.length, 0, 'préalable : aucune solution');
    assert.equal(x.c.niveau, 'critique', 'le constat brut reste critique');
    assert.equal(g.niveauSurplus(x), 'conseil');
    assert.equal(x.aFaire, false);
    assert.ok(g.sansAction(x.c), 'la météo le saura');
  });

  /* ENH-419 : la dépense de la colonie prend la file que le plan occupe déjà ;
     le niveau d'une ligne qui a une solution se lit donc avant ce tri. */
  t('ENH-279 : une ressource au plafond avec une solution garde son niveau et compte', () => {
    const g = charge(PLEINE);
    const l = g.surplusListe(g.simulateDay()), x = ligneDe(l, 'colo');
    assert.ok(x && x.solutions.length, 'préalable : la colonie peut dépenser sur place');
    assert.equal(g.niveauSurplus(x), x.c.niveau);
    assert.equal(g.surplusAFaire(x), true);
    assert.equal(g.surplusAFaire(ligneDe(l, 'mere')), false, 'la mère n\'a rien à faire de son métal');
  });

  t('ENH-279 : le niveau sans solution se lit dans rules.json', () => {
    const r = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'rules.json'), 'utf8'));
    const de = id => r.regles.find(x => x.id === id);
    assert.equal(de('RES_STORAGE_FULL').parametres.niveauSansSolution, 'conseil');
    assert.equal(de('RES_STORAGE_SOON').parametres.niveauSansSolution, 'conseil');
    de('RES_STORAGE_FULL').parametres.niveauSansSolution = 'important';
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = SOIR; });
    PLEINE(s);
    const g = loadApp(s, SOIR, W, null, null, null, r);
    const x = ligneDe(g.aFaire(g.simulateDay()).surplus, 'mere');
    assert.equal(g.niveauSurplus(x), 'important');
  });

  /* ENH-419 : plus d'onglet Ressources en trop. Un plafond qui a un remède est
     une carte de Maintenant, et compte ; sans remède, il se lit dans Conseils,
     pour information, sans chiffre. */
  t('ENH-678 : un plafond avec remède est à faire ; sans remède, le pourcentage en tête suffit', () => {
    const g = charge(HANGAR), h = pagePlan(g);
    const af = g.aFaire(g.simulateDay()), colo = ligneDe(af.surplus, 'colo');
    assert.match(lu(h.section('Planète mère', 'afaire')), /Métal au plafond : [^<]*perdus|Métal au plafond sur Planète mère/, 'le métal de la mère, qui peut agrandir son hangar');
    assert.match(h.section('Planète mère', 'afaire'), /Agrandir/);
    assert.ok(colo && !colo.solutions.length && !g.surplusUtile(colo), 'préalable : la colonie n\'a plus de remède');
    assert.ok(!/Métal au plafond/.test(h.planete('Colonie')), 'pas de carte pour dire qu\'il n\'y a rien à faire');
    assert.match(h.planete('Colonie').split('data-sec')[0], /M(étal)? \d+ ?%/, 'le niveau du hangar se lit en tête');
  });

  t('ENH-279 : une ligne d\'Alertes ne compte que si elle est Important ou Critique et faisable', () => {
    const g = charge();
    const l = (o) => Object.assign({ niveau: 'important', pid: 'mere', vars: {} }, o);
    assert.ok(g.conseilAFaire(l({ action: 'Coloniser' })), 'une action sans prix se fait');
    assert.ok(!g.conseilAFaire(l({ action: '' })), 'sans action, rien à faire');
    assert.ok(g.conseilAFaire(l({ action: '', vars: { url: 'https://x/?page=y' } })), 'un Scanner se fait toujours');
    assert.ok(!g.conseilAFaire(l({ niveau: 'conseil', action: 'Coloniser' })), 'un Conseil ne compte jamais');
    assert.ok(!g.conseilAFaire(l({ action: 'Mine', cost: [9e12, 0, 0] })), 'pas encore payable');
    assert.ok(g.conseilAFaire(l({ action: 'Mine', cost: [1, 0, 0] })), 'payable maintenant');
  });

  /* ENH-419 : ce qui se fait monte dans Maintenant ; Conseils garde le reste. */
  t('ENH-678 : les alertes à faire sont dans À faire, le reste ne se lit que s\'il sert', () => {
    const g = charge(HANGAR), h = pagePlan(g);
    const af = g.aFaire(g.simulateDay()), faire = af.alertes.filter(x => x.aFaire), reste = af.alertes.filter(x => !x.aFaire);
    assert.ok(faire.length && reste.some(x => !g.conseilUtile(x)), 'préalable : des lignes à faire et des lignes sans intérêt');
    const nom = l => (g.S.planets.find(p => p.id === l.pid) || {}).name, cle = l => `data-ign="${g.ignKey(l)}"`;
    for (const l of faire) assert.ok(h.section(nom(l), 'afaire').includes(cle(l)), l.what + ' : à faire');
    for (const l of reste) assert.equal(h.section(nom(l), 'conseils').includes(cle(l)), g.conseilUtile(l), l.what);
  });

  /* Wilfried : Alertes se lit comme Ressources en trop, une ligne par planète. */
  t('ENH-678 : chaque planète a sa ligne, avec le chiffre de ce qui s\'y fait', () => {
    const g = charge(s => { s.planets[1].stock = { m: 0, c: 0, d: 0, at: SOIR }; s.cur = '102'; s.planets[1].gid = '102'; }), h = pagePlan(g);
    assert.equal(h.lignes.length, g.S.planets.length, 'toutes les planètes');
    g.S.planets.forEach(p => {
      const n = +((/À faire <span>(\d+)/.exec(h.section(p.name, 'afaire')) || [])[1] || 0), tete = h.planete(p.name).split('</summary>')[0];
      if (n) assert.match(tete, new RegExp(`class="pl-afaire[^"]*"[^>]*>${n}</span>`), p.name);
      else assert.ok(!/pl-afaire/.test(tete), p.name + ' : rien à faire, pas de chiffre');
    });
  });

  /* Remplace ENH-279 (choix de Wilfried, 2026-12-02) : la météo dit l'état de
     l'empire. Une file vide reste une file vide, même sans geste possible. */
  t('Météo état réel : une file vide sans rien de payable met Activité à l\'orange', () => {
    /* La colonie, file vide, ne peut rien payer ; personne ne peut la livrer. */
    const g = charge(s => {
      s.planets[1].stock = { m: 0, c: 0, d: 0, at: SOIR };
      s.planets[0].stock = { m: 0, c: 0, d: 0, at: SOIR }; s.planets[0].ships = {};
    });
    const af = g.aFaire(g.simulateDay());
    const l = af.alertes.find(x => x.regle === 'INST_QUEUE_EMPTY' && x.pid === 'colo');
    assert.ok(l && !l.aFaire, 'préalable : rien à faire : ' + (l && l.why));
    const el = g.meteoElements().filter(e => e.pid === 'colo' && e.regle === 'INST_QUEUE_EMPTY');
    assert.equal(el.length, 1);
    assert.equal(el[0].niveau, 'important', 'baissée d\'un cran (ISS-166), mais toujours là');
    assert.equal(g.domainColor(g.meteoElements(), 'colo', 'act'), 'warn');
  });

  t('ENH-279 : le jour, rien à mettre à l\'abri, même rappel allumé', () => {
    const midi = new Date(2026, 10, 9, 14, 0, 0).getTime();
    const g = charge(null, midi);
    g.poseRappel({ at: midi - 2 * H });
    pagePlan(g);
    assert.ok(!/à mettre à l'abri/.test((g.html().tdSoir || '').replace(/rien à mettre à l'abri/, '')), g.html().tdSoir);
  });

  t('ENH-678 : le soir, le bandeau compte les planètes qui ont leur mise à l\'abri à lancer', () => {
    const g = charge(s => {
      s.planets[0].ships = { lc: 30, sc: 2 }; s.planets[0].stock = { m: 2e6, c: 1e6, d: 3e5, at: SOIR };
      s.settings.secu = { vaults: ['colo'], rappel: '22:00', jours: [0, 1, 2, 3, 4, 5, 6] };
      s.day = Object.assign({}, s.day, { night: true });
    });
    const h = pagePlan(g), n = (h.partout('afaire').match(/data-ck="securite:fleetsave-nuit:/g) || []).length;
    assert.ok(n > 0, 'préalable : un abri proposé à 22:30 ' + h.tout.slice(0, 600));
    assert.ok(g.html().tdSoir.includes(`${n} planète${n > 1 ? 's' : ''} à mettre à l'abri`), g.html().tdSoir);
  });

  /* ENH-419 : un plafond sans remède se lit dans Conseils, sous sa planète. */
  t('ENH-678 : un plafond gardé pour une cible s\'explique sous sa planète, dans Conseils', () => {
    const g = charge();
    assert.equal(g.surplusUtile({ solutions: [] }), false, 'rien à en dire');
    assert.equal(g.surplusUtile({ solutions: [], epargne: ['Mine de métal 30'] }), true);
    assert.equal(g.surplusUtile({ solutions: [], hangarPlusTard: 1 }), true);
  });

  /* Demande de Wilfried (2026-12-01) : passer sur une planète dans le jeu
     ouvre sa ligne dans le panneau, une fois ; refermée ensuite, elle le reste
     jusqu'au prochain passage sur cette planète. */
  t('changer de planète dans le jeu ouvre sa ligne, une fois', () => {
    const g = charge(s => { s.planets.forEach((p, i) => { p.gid = 100 + i; }); });
    const [mere, colo] = g.S.planets;
    const ouverte = p => /^<details[^>]* open>/.test(g.lignePlanete({p, cle:'conseils', resume:'', n:0}).trim());
    g.S.cur = colo.gid;
    assert.ok(ouverte(colo), 'la planète ouverte dans le jeu s\'ouvre, même sans rien à faire');
    assert.ok(!ouverte(mere), 'les autres gardent leur état');
    g.uiNote('conseils:' + colo.id, false);
    assert.ok(!ouverte(colo), 'refermée par le joueur, elle ne se rouvre pas au relevé suivant');
    g.S.cur = mere.gid;
    assert.ok(ouverte(mere), 'passer sur l\'autre planète ouvre la sienne');
    g.S.cur = colo.gid;
    assert.ok(ouverte(colo), 'revenir sur la planète la rouvre');
  });

  /* ENH-285 garde le squelette d'Aujourd'hui quand un relevé ne change que
     des chiffres : le changement de planète doit quand même ouvrir les lignes. */
  t('un relevé sur une autre planète ouvre ses lignes d\'Aujourd\'hui', () => {
    const g = charge(s => { s.planets.forEach((p, i) => { p.gid = 100 + i; }); });
    const colo = g.S.planets[1];
    g.renderReleve();
    g.S.cur = colo.gid;
    g.renderReleve();
    for (const cle of ['maintenant'])
      assert.equal(g.UI.etats[cle + ':' + colo.id], 'open', cle + ' : la ligne de la planète du jeu s\'ouvre au relevé');
    // ENH-410 : Expéditions ouvre la planète du jeu si elle a une expédition, sinon la première qui en a une
    const expo = g.S.planets.filter(p => g.UI.etats['expo:' + p.id] === 'open');
    assert.ok(expo.length <= 1, 'expo : une seule ligne ouverte');
  });

  /* Demande de Wilfried (2026-12-01) : Maintenant aussi se lit planète par
     planète, à la couleur de la planète ; les lignes suivent l'ordre du jeu,
     comme partout (même jour, choix suivant de Wilfried). */
  t('Maintenant : une ligne par planète, dans l\'ordre du jeu', () => {
    const g = charge();
    const plan = g.simulateDay(), a0 = plan.sessions[0].acts;
    assert.ok(a0.length, 'préalable : le plan propose des cartes');
    g.VIEWS.today(); g.REFRESH.today();
    const h = g.html().tdNow;
    const lignes = [...h.matchAll(/<details class="card ligne pl-onglet"[^>]*>\s*<summary data-fold="maintenant:([^"]+)"/g)].map(x => x[1]);
    assert.ok(lignes.length, 'des lignes par planète : ' + h.slice(0, 300));
    const rangs = lignes.map(id => g.S.planets.findIndex(p => p.id === id));
    assert.deepEqual(rangs, rangs.slice().sort((a, b) => a - b), 'les lignes suivent l\'ordre des planètes : ' + rangs);
    // l'ordre du jeu retourné : les lignes suivent, quelle que soit la carte à suivre
    const r = charge(s => { s.planets.reverse(); });
    r.VIEWS.today(); r.REFRESH.today();
    const ids = [...r.html().tdNow.matchAll(/<summary data-fold="maintenant:([^"]+)"/g)].map(x => x[1]);
    const rr = ids.map(id => r.S.planets.findIndex(p => p.id === id));
    assert.ok(ids.length > 1, 'préalable : plusieurs planètes ont des cartes');
    assert.deepEqual(rr, rr.slice().sort((a, b) => a - b), 'ordre du jeu retourné : ' + rr);
    assert.equal(new Set(lignes).size, lignes.length, 'une seule ligne par planète');
    assert.match(h, /pl-onglet"[^>]*style="--pc:var\(--p\d+\)"/, 'à la couleur de la planète');
  });
};
