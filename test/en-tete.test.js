/* ENH-77 : un en-tête qui ne garde que le quotidien — Actualiser quand le plan
   en souffre, le mode nuit qui s'allume seul, la météo en icône.
   Lancé par test/run.js. */
module.exports = ({ t, assert, loadApp, fixtureState, SOIR, lu }) => {
  const W = ['S', 'header', 'render', 'VIEWS', 'simulateDay', 'releveARelire', 'FRAIS_MS', 'carteSur', 'arriveesInconnues', 'RELEVE_PLAFONDS', 'stockNow', 'cargaisonsPosees',
    'nuitAuto', 'nuitAutoCle', 'modeNuit', 'finDeNuit', 'renderMeteo', 'meteoHtml', 'meteoElements', 'meteoOuvre', 'meteoFerme',
    'meteoDehors', 'meteoTouche', 'meteoFiltre', 'REGLES_ERR', 'APP_VERSION', 'dailyMissions', 'releveDemande'];
  const MIN = 60e3;
  /** Deux planètes que le jeu nomme, relevées à SOIR. */
  const charge = (mod, now, rules) => {
    const s = fixtureState();
    s.host = 's1-fr.ogame.gameforge.com';
    /* Défense lue (ISS-268) : jamais lue, elle fait sortir Actualiser à elle seule. */
    s.planets.forEach((p, i) => { p.stock.at = SOIR; p.gid = String(101 + i); p.def = 0; });
    /* Ces vérifications jugent les faits et le plafond, pas la durée de
       confiance (2026-12-10, test/cartes-perimees.test.js) : réglée à 24 h,
       elle ne les masque pas. */
    s.settings.confiance = 1440;
    if (mod) mod(s);
    return loadApp(s, now == null ? SOIR : now, W, null, null, null, rules);
  };
  const html = () => require('fs').readFileSync(require('path').join(__dirname, '..', 'sidepanel.html'), 'utf8');

  /* ---------- ce qui quitte l'en-tête ---------- */
  t('ENH-77 : l\'en-tête ne porte plus ni version, ni classe, ni synchro, ni interrupteur d\'heure', () => {
    const h = html(), top = h.slice(h.indexOf('<header'), h.indexOf('</header>'));
    for (const id of ['appVer', 'uniBadge', 'tzBtn', 'tzLbl']) assert.ok(!top.includes(`id="${id}"`), id);
    for (const id of ['majBtn', 'meteo', 'nightBtn', 'gearBtn']) assert.ok(top.includes(`id="${id}"`), id + ' reste');
    assert.ok(top.indexOf('id="majBtn"') < top.indexOf('id="meteo"') && top.indexOf('id="meteo"') < top.indexOf('id="nightBtn"')
      && top.indexOf('id="nightBtn"') < top.indexOf('id="gearBtn"'), 'Actualiser · Météo · Nuit · Réglages');
  });

  t('ENH-77 : la version et la synchro se lisent dans Réglages › Données', () => {
    const g = charge(s => { s.syncAt = SOIR - 5 * MIN; });
    const h = lu(g.VIEWS.settings());
    assert.ok(h.includes(`v${g.APP_VERSION}`), 'la version');
    assert.match(h, /Dernière synchro : \d\d:\d\d/);
  });

  t('ENH-77 : l\'heure locale ou serveur se choisit dans Réglages › Affichage', () => {
    const g = charge();
    const h = lu(g.VIEWS.settings());
    assert.match(h, /<select id="sTz"[^>]*>.*<option value="local"[^>]*>Heure locale<\/option>.*<option value="server"[^>]*>Heure du serveur<\/option>/s);
  });

  t('ENH-77 : un rules.json illisible se dit dans un bandeau, hors de l\'en-tête', () => {
    const g = charge(null, null, null);
    g.header();
    const b = g.el('reglesErr');
    assert.match(lu(b.innerHTML || b.textContent), /illisibles/);
    assert.equal(b.hidden, false);
    assert.ok(html().includes('id="reglesErr"'));
    const ok = charge(); ok.header();
    assert.equal(ok.el('reglesErr').hidden, true, 'rien à dire, rien d\'affiché');
  });

  /* ---------- Actualiser ---------- */
  /* ENH-412 : le stock se recalcule par la production ; l'âge seul ne fait
     plus sortir le bouton en deçà d'un plafond de sûreté (24 h). Remplace
     les seuils d'ENH-77 (60 min avec carte, 3 h sans), choisis par Wilfried
     le 2026-12-08. */
  t('ENH-412 : une planète relevée il y a 2 h, rien d\'arrivé depuis, ne fait pas sortir Actualiser', () => {
    const g = charge(s => { s.planets.forEach(p => { p.stock.at = SOIR - 120 * MIN; }); });
    assert.equal(g.FRAIS_MS, 24 * 60 * MIN, 'plafond de 24 h par défaut');
    assert.equal(g.releveARelire().sort, false);
    g.header();
    assert.ok(g.el('majBtn').hidden);
  });

  t('ENH-412 : au-delà du plafond, le bouton sort', () => {
    const g = charge(s => { s.planets[1].stock.at = SOIR - 25 * 60 * MIN; });
    const ar = g.releveARelire();
    assert.equal(ar.sort, true);
    assert.equal(g.releveDemande(), undefined, 'tout se relit');
  });

  t('ENH-412 : le plafond se règle, et un ancien réglage en minutes retombe sur le défaut', () => {
    assert.deepEqual([...charge().RELEVE_PLAFONDS], [360, 720, 1440, 2880]);
    const six = charge(s => { s.settings.releveFrais = 360; s.planets.forEach(p => { p.stock.at = SOIR - 7 * 60 * MIN; }); });
    assert.equal(six.releveARelire().sort, true, '7 h, réglé à 6 h');
    const ancien = charge(s => { s.settings.releveFrais = 20; s.planets.forEach(p => { p.stock.at = SOIR - 7 * 60 * MIN; }); });
    assert.equal(ancien.releveARelire().sort, false, '20 min d\'avant ENH-412 : 24 h');
  });

  /* Les faits que l'extrapolation ne suit pas. */
  const COORDS = ['1:1:1', '1:1:2'];
  const vols = (moves, arrived) => charge(s => {
    s.planets.forEach((p, i) => { p.coords = COORDS[i]; p.stock.at = SOIR - 120 * MIN; });
    s.moves = moves || []; s.arrived = arrived || [];
  });
  const sec = ms => ms / 1000;

  t('ENH-412 : un retour d\'expédition arrivé sans butin lu fait sortir le bouton, et tout se relit', () => {
    const g = vols([], [{ mission: 15, ret: true, origin: COORDS[1], dest: '1:2:16', arrival: sec(SOIR - 30 * MIN), ships: { 203: 10 }, cargo: [0, 0, 0], camp: 'own' }]);
    const ar = g.releveARelire();
    assert.equal(ar.sort, true);
    assert.equal(ar.arrivees.length, 1);
    assert.equal(ar.arrivees[0].quoi, 'expédition');
    /* Borné à Ressources, le relevé laissait vieillir tout le reste : le
       bouton ne sortait presque plus que pour ces faits (signalé par Wilfried). */
    assert.equal(g.releveDemande(), undefined, 'tout le relevé, pas seulement Ressources');
    g.header();
    assert.match(g.el('majBtn').title, /Stock à relire : .*retour d'expédition/);
  });

  t('ENH-412 : un retour d\'expédition déjà tranché par le journal ne fait pas sortir le bouton', () => {
    const at = SOIR - 30 * MIN;
    const g = vols([], [{ mission: 15, ret: true, origin: COORDS[1], dest: '1:2:16', arrival: sec(at), ships: { 203: 10 }, cargo: [0, 0, 0], camp: 'own' }]);
    g.S.expoLog = [{ at, retour: { at, final: true, cargo: [0, 0, 0] } }];
    assert.equal(g.releveARelire().sort, false);
  });

  t('ENH-412 : un transport à cargaison lue ne fait pas sortir le bouton, sans cargaison lue si', () => {
    const t = { mission: 3, ret: false, origin: COORDS[0], dest: COORDS[1], arrival: sec(SOIR - 30 * MIN), ships: { 203: 10 }, camp: 'own' };
    assert.equal(vols([], [Object.assign({ cargo: [1000, 0, 0] }, t)]).releveARelire().sort, false, 'cargaison lue');
    const inconnu = vols([], [t]).releveARelire();
    assert.equal(inconnu.sort, true, 'cargaison inconnue');
    assert.equal(inconnu.arrivees[0].quoi, 'livraison');
  });

  t('ENH-412 : une cargaison sûre arrivée depuis la lecture s\'ajoute au stock, une seule fois', () => {
    const t = { mission: 3, ret: false, origin: COORDS[0], dest: COORDS[1], arrival: sec(SOIR - 30 * MIN), ships: { 203: 10 }, camp: 'own', cargo: [1000, 2000, 300] };
    const sans = vols().stockNow(vols().S.planets[1]);
    const g = vols([], [t, Object.assign({}, t)]);
    const avec = g.stockNow(g.S.planets[1]);
    assert.deepEqual(avec.map((x, j) => Math.round(x - sans[j])), [1000, 2000, 300]);
    assert.deepEqual(g.cargaisonsPosees(g.S.planets[0]), [0, 0, 0], 'rien pour la planète qui a livré');
    const copie = Object.assign({}, g.S.planets[1]);
    assert.deepEqual(g.cargaisonsPosees(copie), [0, 0, 0], 'une copie simulée a déjà son stock projeté');
    g.S.planets[1].stock.at = SOIR - 10 * MIN;
    assert.deepEqual(g.cargaisonsPosees(g.S.planets[1]), [0, 0, 0], 'relue après l\'arrivée : déjà dans le stock lu');
  });

  t('ENH-412 : un butin inconnu ne s\'ajoute pas au stock', () => {
    const g = vols([], [{ mission: 15, ret: true, origin: COORDS[1], dest: '1:2:16', arrival: sec(SOIR - 30 * MIN), ships: { 203: 10 }, cargo: [0, 0, 0], camp: 'own' }]);
    assert.deepEqual(g.cargaisonsPosees(g.S.planets[1]), [0, 0, 0]);
  });

  t('ENH-412 : un fait de stock et un chantier à recompter : tout se relit aussi', () => {
    const g = vols([], [{ mission: 15, ret: true, origin: COORDS[1], dest: '1:2:16', arrival: sec(SOIR - 30 * MIN), ships: { 203: 10 }, cargo: [0, 0, 0], camp: 'own' }]);
    g.S.planets[0].def = null; g.S.planets[0].b.shipyard = 2;
    assert.equal(g.releveDemande(), undefined);
  });

  t('ENH-412 : une attaque arrivée fait sortir le bouton, un espion non', () => {
    const h = m => ({ mission: m, ret: false, origin: '2:2:2', dest: COORDS[0], arrival: sec(SOIR - 10 * MIN), hostile: true, camp: 'hostile' });
    assert.equal(vols([h(1)]).releveARelire().arrivees[0].quoi, 'attaque');
    assert.equal(vols([h(6)]).releveARelire().sort, false, 'un espion ne prend rien');
  });

  t('ENH-412 : ce qui est arrivé avant la lecture, sur une lune ou pas encore arrivé ne compte pas', () => {
    const r = (dt, extra) => Object.assign({ mission: 15, ret: true, origin: COORDS[0], dest: '1:2:16', arrival: sec(SOIR + dt), ships: { 203: 1 }, cargo: [0, 0, 0], camp: 'own' }, extra);
    assert.equal(vols([r(10 * MIN)]).releveARelire().sort, false, 'encore en vol');
    assert.equal(vols([], [r(-180 * MIN)]).releveARelire().sort, false, 'arrivé avant la lecture');
    assert.equal(vols([], [r(-30 * MIN, { originLune: true })]).releveARelire().sort, false, 'posé sur la lune');
  });

  t('ENH-77 : une planète jamais relevée fait sortir le bouton', () => {
    const g = charge(s => { s.planets[1].bNeuve = 1; });
    assert.equal(g.releveARelire().sort, true);
  });

  t('ENH-77 : la synchro passe dans l\'infobulle du bouton', () => {
    const g = charge(s => { s.syncAt = SOIR - 2 * MIN; s.planets.forEach(p => { p.stock.at = SOIR - 200 * MIN; }); });
    g.header();
    assert.match(g.el('majBtn').title, /synchro \d\d:\d\d/);
  });

  /* Un lot sorti du chantier : le jeu dit ce qu'il construit, jamais combien.
     Une carte « Ouvrir la page Chantier spatial » demandait d'aller relire la
     page à côté du bouton qui le fait ; c'est le bouton qui le dit. */
  const lotSorti = (age, mod) => charge(s => {
    s.planets.forEach(p => { p.b.shipyard = Math.max(p.b.shipyard || 0, 2); });
    s.planets[0].shipsAt = SOIR - 2 * 3600e3;
    s.planets[0].flotteFloue = SOIR - age;
    if (mod) mod(s);
  });

  t('chantier à recompter : pas de carte « Ouvrir la page », le bouton Actualiser sort', () => {
    const g = lotSorti(10 * MIN);
    assert.ok(!g.dailyMissions().some(m => /Ouvrir la page Chantier/.test(m.what || '')), 'plus de carte de lecture');
    const ar = g.releveARelire();
    assert.equal(ar.sort, true, 'stock frais, mais chantier à recompter');
    assert.equal(ar.chantier.length, 1);
    g.header();
    assert.ok(!g.el('majBtn').hidden);
    assert.match(g.el('majBtn').title, /Chantier à recompter/);
  });

  t('chantier à recompter seul : le relevé se borne au chantier et à la défense', () => {
    assert.deepEqual(lotSorti(10 * MIN).releveDemande(), ['shipyard', 'defenses']);
    const vieux = lotSorti(10 * MIN, s => { s.planets.forEach(p => { p.stock.at = SOIR - 1500 * MIN; }); });
    assert.equal(vieux.releveDemande(), undefined, 'stock trop vieux : tout se relit');
  });

  t('un lot encore en route ne fait pas sortir le bouton', () => {
    const g = lotSorti(-10 * MIN);
    assert.equal(g.releveARelire().sort, false, 'la page dirait le même compte qu\'avant');
  });

  t('défense jamais lue : pas de carte « Ouvrir la page Défense », le bouton Actualiser sort', () => {
    const g = charge(s => { s.planets.forEach(p => { p.b.shipyard = Math.max(p.b.shipyard || 0, 2); p.def = 0; }); s.planets[1].def = null; });
    assert.ok(!g.dailyMissions().some(m => /Ouvrir la page Défense/.test(m.what || '')), 'plus de carte de lecture');
    const ar = g.releveARelire();
    assert.equal(ar.sort, true);
    assert.equal(ar.defense.length, 1);
    assert.deepEqual(g.releveDemande(), ['shipyard', 'defenses']);
    g.header();
    assert.match(g.el('majBtn').title, /Défense jamais lue/);
    const lue = charge(s => { s.planets.forEach(p => { p.b.shipyard = Math.max(p.b.shipyard || 0, 2); p.def = 0; }); });
    assert.equal(lue.releveARelire().sort, false, 'toutes lues, stock frais : rien à relire');
  });

  t('ENH-77 : une carte se reconnaît à sa planète, quelle que soit sa façon de la dire', () => {
    const g = charge();
    const [mere, colo] = g.S.planets;
    assert.ok(g.carteSur({ pid: 'mere' }, mere) && !g.carteSur({ pid: 'mere' }, colo));
    assert.ok(g.carteSur({ p: 1 }, colo));
    assert.ok(g.carteSur({ tags: ['Colonie'] }, colo));
    assert.ok(!g.carteSur({}, mere), 'une carte d\'empire n\'a pas de planète');
  });

  /* ---------- le mode nuit automatique ---------- */
  const AVANT = new Date(2026, 10, 8, 22, 5).getTime();   // nuit à 23:00, une heure d'avance
  const TOT = new Date(2026, 10, 8, 21, 50).getTime();
  const nuitA = (h, mod) => charge(s => { s.day = Object.assign(s.day || {}, { nightStart: 23, nightEnd: 7 }); if (mod) mod(s); }, h);

  t('ENH-77 : le mode nuit s\'allume seul une heure avant la nuit, et le dit', () => {
    const g = nuitA(AVANT);
    assert.ok(g.nuitAuto(), 'allumé');
    assert.equal(g.S.day.night, true);
    assert.match(g.el('toast').textContent, /Mode nuit activé automatiquement/);
  });

  t('ENH-77 : pas avant l\'heure', () => {
    const g = nuitA(TOT);
    assert.ok(!g.nuitAuto());
    assert.equal(g.S.day.night, false);
  });

  t('ENH-77 : éteint à la main, il ne se rallume pas la même nuit', () => {
    const g = nuitA(AVANT);
    g.nuitAuto();
    g.modeNuit(false);
    assert.ok(!g.nuitAuto(), 'pas deux fois');
    assert.equal(g.S.day.night, false);
  });

  t('ENH-77 : la nuit suivante, il se rallume', () => {
    const g = nuitA(AVANT, s => { s.day.nuitAutoFaite = '2026-11-07'; });
    assert.ok(g.nuitAuto());
  });

  t('ENH-77 : après minuit, c\'est encore la nuit de la veille', () => {
    const g = nuitA(new Date(2026, 10, 9, 1, 0).getTime());
    assert.equal(g.nuitAutoCle(new Date(2026, 10, 9, 1, 0).getTime()), '2026-11-08');
    assert.equal(g.nuitAutoCle(AVANT), '2026-11-08');
    assert.equal(g.nuitAutoCle(TOT), null);
  });

  t('ENH-77 : réglable, et rien quand la nuit est vide', () => {
    assert.ok(!nuitA(AVANT, s => { s.day.nuitAuto = false; }).nuitAuto(), 'désactivé');
    assert.ok(nuitA(TOT, s => { s.day.nuitAvance = 2; }).nuitAuto(), 'deux heures d\'avance');
    assert.ok(!nuitA(AVANT, s => { s.day.nightStart = 7; s.day.nightEnd = 7; }).nuitAuto(), 'coucher = réveil : aucune nuit');
  });

  t('ENH-77 : allumé à la main avant l\'heure, il ne se rallume pas après une extinction', () => {
    const g = nuitA(AVANT, s => { s.day.night = true; s.day.until = SOIR + 9 * 3600e3; });
    assert.ok(!g.nuitAuto(), 'déjà allumé : rien à faire');
    g.modeNuit(false);
    assert.ok(!g.nuitAuto(), 'la nuit est comptée comme faite');
  });

  /* ISS-434 : à 21 h le mode nuit s'allume seul, le joueur l'éteint pour continuer
     à jouer. Le plan revenait, mais chaque planète gardait sa carte « Avant la
     nuit : envoie… » : la soirée restait une soirée de mise à l'abri. */
  const abri = g => g.dailyMissions().filter(m => /^(night|cargo-split)(:|$)/.test(m.id));
  t('ISS-434 : éteint à la main dans la soirée, plus de carte de mise à l\'abri cette nuit', () => {
    const g = nuitA(AVANT);
    assert.ok(abri(g).length, 'avant, la soirée annonce la mise à l\'abri');
    g.nuitAuto();
    g.modeNuit(false);
    assert.equal(g.S.day.night, false);
    assert.deepEqual(abri(g).map(m => m.id), [], 'le joueur continue de jouer');
  });

  t('ISS-434 : rallumé, la mise à l\'abri revient', () => {
    const g = nuitA(AVANT);
    g.nuitAuto(); g.modeNuit(false); g.modeNuit(true);
    assert.ok(abri(g).length);
  });

  t('ISS-434 : la nuit suivante, la mise à l\'abri revient d\'elle-même', () => {
    const g = nuitA(AVANT + 24 * 3600e3, s => { s.day.nuitCoupee = '2026-11-08'; s.day.nuitAutoFaite = '2026-11-08'; });
    assert.ok(abri(g).length, 'le choix ne valait que pour la nuit du 8');
  });

  t('ISS-434 : éteint à la main l\'après-midi, la soirée garde sa mise à l\'abri', () => {
    const g = nuitA(new Date(2026, 10, 8, 15, 0).getTime(), s => { s.day.night = true; s.day.until = SOIR + 9 * 3600e3; });
    g.modeNuit(false);
    assert.equal(g.S.day.nuitCoupee || null, null, 'une absence finie ne dit rien de la nuit');
  });

  t('ENH-77 : l\'allumage automatique ne lance aucun relevé (lecture seule)', () => {
    const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'src/vues/entete.js'), 'utf8');
    const corps = src.slice(src.indexOf('export function nuitAuto('), src.indexOf('\n}', src.indexOf('export function nuitAuto(')));
    assert.ok(corps.length > 20 && !/faitLeReleve|location|navigate/.test(corps), corps);
  });

  t('ENH-77 : les réglages du mode nuit automatique sont dans Profil et plan du jour', () => {
    const h = lu(charge().VIEWS.settings());
    assert.match(h, /data-day="nuitAuto"[^>]*checked/);
    assert.match(h, /data-day="nuitAvance"/);
  });

  /* ---------- la météo en icône ---------- */
  t('ENH-77 : la météo est une icône fermée, colorée par la pire planète', () => {
    const g = charge();
    g.renderMeteo();
    const h = g.el('meteo').innerHTML;
    assert.match(h, /data-meteo-tog="1"[^>]*aria-expanded="false"/);
    assert.match(h, /class="mt-grid mt-pop" hidden/);
    assert.match(h, /class="mt-band"[^>]*>\s*<span class="mt-(good|warn|bad)">/);
  });

  t('ENH-77 : un clic ouvre le panneau, un second le ferme, rien ne s\'écrit', () => {
    const g = charge();
    g.renderMeteo();
    const tog = { closest: sel => sel === '[data-meteo-tog]' ? {} : null };
    g.click('meteo', tog);
    assert.ok(!/mt-pop" hidden/.test(g.el('meteo').innerHTML), 'ouvert');
    assert.match(g.el('meteo').innerHTML, /aria-expanded="true"/);
    g.click('meteo', tog);
    assert.ok(/mt-pop" hidden/.test(g.el('meteo').innerHTML), 'refermé');
    assert.ok(!/meteo/.test(JSON.stringify(g.saved().ui || {})), 'un panneau volant ne se retient pas');
  });

  t('ENH-77 : Échap et un clic en dehors le ferment', () => {
    const g = charge();
    g.meteoOuvre();
    g.meteoTouche({ key: 'Escape' });
    assert.ok(/mt-pop" hidden/.test(g.el('meteo').innerHTML), 'Échap');
    g.meteoOuvre();
    g.meteoDehors({ closest: () => null });
    assert.ok(/mt-pop" hidden/.test(g.el('meteo').innerHTML), 'clic en dehors');
    g.meteoOuvre();
    g.meteoDehors({ closest: sel => sel === '#meteo' ? {} : null });
    assert.ok(!/mt-pop" hidden/.test(g.el('meteo').innerHTML), 'un clic dedans le laisse ouvert');
  });

  t('ISS-124 : le clic qui ouvre la météo ne la referme pas en remontant au document', () => {
    const g = charge();
    /* Le bouton cliqué, tel que le voit l'écoute de document : renderMeteo l'a
       déjà remplacé, il n'est plus dans la page et n'a plus d'ancêtre #meteo. */
    const tog = { isConnected: false, closest: sel => sel === '[data-meteo-tog]' ? {} : null };
    g.click('meteo', tog);
    g.meteoDehors(tog);
    assert.ok(!/mt-pop" hidden/.test(g.el('meteo').innerHTML), 'toujours ouvert après la remontée du clic');
    g.meteoDehors({ isConnected: true, closest: () => null });
    assert.ok(/mt-pop" hidden/.test(g.el('meteo').innerHTML), 'un vrai clic en dehors le ferme encore');
  });

  t('ENH-77 : choisir une planète dans le panneau filtre et le referme', () => {
    const g = charge();
    g.meteoOuvre();
    g.click('meteo', { closest: sel => sel === '[data-meteo-p]' ? { dataset: { meteoP: 'colo' } } : null });
    assert.equal(g.meteoFiltre().id, 'colo');
    assert.equal(g.el('meteoFiltre').hidden, false, 'la puce');
    assert.ok(/mt-pop" hidden/.test(g.el('meteo').innerHTML), 'refermé sur les cartes filtrées');
  });
};
