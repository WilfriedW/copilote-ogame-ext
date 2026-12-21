/* La carte de retour d'expédition du mode mineur disait « 81 sont à vendre
   au ferrailleur » sans dire lesquels (demande de Wilfried, 2026-12-02). Elle
   les nomme désormais, type par type, et mène à la page Marchand de la
   planète de départ, sans rien y remplir. ENH-346. Lancé par test/run.js. */
const { loadApp, fixtureState } = require('./harness');

module.exports = ({ t, assert, lu }) => {
  const MIDI = new Date(2026, 10, 8, 14, 0, 0).getTime();
  const HOST = 's1-fr.ogame.gameforge.com';
  const WANT = ['retourTrouvesCartes', 'flotteCible', 'S', 'VIEWS', 'REFRESH'];
  const retour = (trouves) => {
    const envoi = { lc: 200, pr: 1, pf: 1, ds: 1 }, ret = Object.assign({}, envoi);
    for (const [k, n] of Object.entries(trouves)) ret[k] = (ret[k] || 0) + n;
    const r = MIDI - 3600e3;
    return { cle: '1:142:8>1:142:16@' + r, sys: '1:142', de: '1:142:8', dest: '1:142:16', aller: r - 4 * 3600e3, at: r,
      envoi: { ships: envoi, at: r - 4 * 3600e3, src: 'aller' }, retour: { at: r, ships: ret, cargo: [0, 0, 0], lu: r, final: true },
      evenement: 'vaisseaux', trouves: Object.assign({}, trouves) };
  };
  const charge = (modifier) => {
    const s = fixtureState();
    s.tech.astro = 9; s.tech.hyperdrive = 6; s.tech.impulse = 6;
    s.settings.top1 = 5e9; s.settings.cls = 'explorer';
    s.planets[0].ships = { lc: 1000, pr: 3, ds: 1, pf: 3 };
    s.planets[1].ships = {};
    s.profil = Object.assign({}, s.profil, { style: 'mineur', set: true, flotteExpo: true });
    if (modifier) modifier(s);
    s.planets.forEach((p, i) => { p.stock.at = MIDI; p.gid = String(101 + i); });
    return loadApp(s, MIDI, WANT);
  };
  const cartes = g => g.retourTrouvesCartes(MIDI, g.flotteCible(MIDI));
  // un surplus de croiseurs et d'éclaireurs que deux jours d'expéditions n'absorbent pas
  const gros = s => { s.host = HOST; s.planets[0].ships.cr = 20047; s.planets[0].ships.pf = 3034; s.expoLog = [retour({ cr: 47, pf: 34, pr: 5 })]; };

  t('ENH-346 : la carte nomme les vaisseaux à vendre, type par type', () => {
    const c = cartes(charge(gros))[0];
    assert.match(c.why, /dont 81 sont à vendre au ferrailleur/, c.why);
    assert.deepEqual(c.faits, ['À vendre : 34 éclaireurs, 47 croiseurs']);
    assert.ok(c.how.some(x => /depuis Planète mère : vends 34 éclaireurs, 47 croiseurs/.test(x)), c.how.join(' | '));
  });

  t('ENH-346 : un seul vaisseau se dit au singulier, les milliers se séparent', () => {
    const c = cartes(charge(s => { s.planets[0].ships.cr = 21200; s.planets[0].ships.bs = 30001; s.expoLog = [retour({ cr: 1200, bs: 1 })]; }))[0];
    assert.match(c.faits[0], /^À vendre : 1\s200 croiseurs, 1 vaisseau de bataille$/, c.faits[0]);
  });

  t('ENH-346 : rien à vendre, rien à lister ni à ouvrir', () => {
    const c = cartes(charge(s => { s.host = HOST; s.planets[0].ships.cr = 40; s.expoLog = [retour({ cr: 40 })]; }))[0];
    assert.equal(c.faits, undefined);
    assert.equal(c.url, undefined);
  });

  t('ENH-346 : la carte ouvre la page Ferrailleur de la planète de départ', () => {
    const c = cartes(charge(gros))[0];
    assert.equal(c.url, `https://${HOST}/game/index.php?page=ingame&component=trader&cp=101&action=scrap`);
    // serveur inconnu : pas de lien inventé
    const sans = cartes(charge(s => { gros(s); delete s.host; }))[0];
    assert.equal(sans.url, undefined);
  });

  t('ENH-346 : Expédition affiche la liste sur la carte et le lien au clic', () => {
    const g = charge(gros);
    g.VIEWS.expedition(); g.REFRESH.expedition();
    const h = g.html().expoBloc || '';
    const li = (h.match(/<li class="pour-info"(?:(?!<\/li>)[\s\S])*vaisseaux trouvés[\s\S]*?À vendre[\s\S]*?<\/li>/) || [''])[0];
    assert.ok(li, 'la carte de retour est dans Expédition (ENH-678)');
    assert.match(lu(li), /À vendre : 34 éclaireurs, 47 croiseurs/);
    assert.match(li, /data-go="https:\/\/s1-fr\.ogame\.gameforge\.com\/game\/index\.php\?page=ingame&amp;component=trader&amp;cp=101&amp;action=scrap"/);
  });
};
