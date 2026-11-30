/* ENH-245, 3e partie : des satellites refusés que les centrales ont rendus
   superflus se vendent au ferrailleur quand ce qu'il rend avance un besoin en
   attente d'au moins `gainMinH` heures ; sinon ils restent en marge, non
   comptés. Le risque se chiffre en débris. Lancé par test/run.js. */
const { loadApp, fixtureState } = require('./harness');

module.exports = ({ t, assert }) => {
  const SOIR = new Date(2026, 10, 8, 22, 30, 0).getTime();
  const WANT = ['S', 'satsMargeCartes', 'dailyMissions', 'production', 'remplacementSats', 'satsReglages', 'fmt'];
  /* 130 satellites refusés ; les centrales couvrent déjà la consommation sans
     eux, marge comprise. */
  const charge = (modifier, rules) => {
    const s = fixtureState();
    s.planets.forEach(p => { p.stock.at = SOIR; });
    s.settings.cls = 'collector'; s.settings.sats = false; s.tech.energy = 12; s.day.focus = 'eco';
    const p = s.planets[1]; p.tmax = 16; p.sats = 130;
    Object.assign(p.b, { metal: 24, crystal: 22, deut: 24, solar: 30, fusion: 15, robot: 10, nanite: 1, shipyard: 6, terra: 5 });
    if (modifier) modifier(s);
    const g = loadApp(s, SOIR, WANT, undefined, undefined, undefined, rules);
    const q = g.S.planets[1], sans = () => g.production(Object.assign({}, q, { sats: 0 }));
    q.eAdj = 0; q.eAdj = Math.ceil(sans().eCons * 1.1) - sans().eProd;
    return g;
  };
  const regles = over => {
    const r = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'rules.json'), 'utf8'));
    r.satellites = Object.assign({}, r.satellites, over);
    return r;
  };
  /* Un plan réduit : un besoin en attente sur la colonie, à qui il manque du cristal. */
  const plan = (miss, p) => ({ sessions: [{ waits: [{ p: p == null ? 1 : p, what: 'Astrophysique 15', miss }] }] });

  t('ENH-245 : sans besoin en attente, les satellites restent en marge, non comptés', () => {
    const g = charge();
    assert.equal(g.remplacementSats(g.S.planets[1]), null, 'les centrales suffisent');
    const c = g.satsMargeCartes(plan([0, 0, 0]));
    assert.equal(c.length, 1);
    const e = Math.round(130 * 28.6);
    assert.equal(c[0].id, 'sats-marge:colo');
    assert.equal(c[0].what, `Marge satellites : +${g.fmt(e)} d'énergie, non comptée`);
    assert.match(c[0].why, /jamais comptés pour justifier une mine\. Aucun besoin en attente ici ne gagnerait à les vendre\./);
    // les débris au taux de l'univers (30 % par défaut)
    assert.ok(c[0].why.includes(`partent en débris : ${g.fmt(Math.floor(130 * 2000 * 0.3))} de cristal`), c[0].why);
  });

  t('ENH-245 : le ferrailleur, quand il fait partir un besoin assez tôt', () => {
    const g = charge(null, regles({ gainMinH: 0.01 }));
    const c = g.satsMargeCartes(plan([0, 5e6, 0]))[0];
    assert.equal(c.id, 'sats-ferraille:colo');
    assert.equal(c.what, 'Vendre 130 satellites solaires au ferrailleur');
    assert.match(c.why, /Le ferrailleur rend environ .+ \(35 %\), et Astrophysique 15 le fait partir .+ plus tôt\./, c.why);
    assert.ok(c.how[0].startsWith('Marchand › Ferrailleur, depuis '), c.how[0]);
  });

  t('ENH-245 : un gain sous le seuil, les satellites restent en marge et la carte le chiffre', () => {
    // il ne manque que 1 000 de cristal : la vente ne gagne que quelques minutes
    const g = charge(null, regles({ gainMinH: 168 }));
    const c = g.satsMargeCartes(plan([0, 1000, 0]))[0];
    assert.equal(c.id, 'sats-marge:colo');
    assert.match(c.why, /Les vendre ne ferait partir Astrophysique 15 que .+ plus tôt, sous le seuil de 168 h\./, c.why);
  });

  t('ENH-245 : un besoin d\'une autre planète ne compte pas', () => {
    const g = charge(null, regles({ gainMinH: 0.01 }));
    assert.equal(g.satsMargeCartes(plan([0, 5e6, 0], 0))[0].id, 'sats-marge:colo');
  });

  t('ENH-245 : satellites autorisés, ou centrale encore à monter, pas de carte', () => {
    assert.deepEqual(charge(s => { s.settings.sats = true; }).satsMargeCartes(plan([0, 5e6, 0])), []);
    const g = charge();
    g.S.planets[1].eAdj -= 3000;
    assert.ok(g.remplacementSats(g.S.planets[1]), 'il faut encore une centrale');
    assert.deepEqual(g.satsMargeCartes(plan([0, 5e6, 0])), []);
  });

  t('ENH-245 : la carte entre dans les missions du jour, et le seuil se lit dans rules.json', () => {
    const g = charge();
    assert.ok(g.dailyMissions(plan([0, 0, 0])).some(m => m.id === 'sats-marge:colo'));
    assert.equal(g.satsReglages().gainMinH, 2);
    assert.equal(charge(null, regles({ gainMinH: -3 })).satsReglages().gainMinH, 2);
  });
};
