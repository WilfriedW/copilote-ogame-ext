/* ENH-495 : un pack de sons « UwU » au choix, le carillon d'origine restant
   celui par défaut. Le son se vérifie sur un WebAudio factice qui retient
   chaque oscillateur : sa forme, ses fréquences, son départ.
   Lancé par test/run.js. */
module.exports = ({ t, ta, assert, loadApp, fixtureState, SOIR, lu }) => {
  /** Un AudioContext qui ne joue rien et retient ce qu'on lui fait jouer. */
  function audioFactice() {
    const joues = [];
    const param = () => {
      const p = { value: 0, pts: [], setValueAtTime(v, at) { p.pts.push(['set', v, at]); }, exponentialRampToValueAtTime(v, at) { p.pts.push(['exp', v, at]); } };
      return p;
    };
    const noeud = extra => Object.assign({ connect(n) { this.vers = n; return n; } }, extra);
    class Ctx {
      constructor() { this.currentTime = 0; this.state = 'running'; this.destination = noeud({ nom: 'sortie' }); }
      resume() {}
      createOscillator() { const o = noeud({ type: 'sine', frequency: param(), start(at) { o.depart = at; }, stop(at) { o.fin = at; } }); joues.push(o); return o; }
      createGain() { return noeud({ gain: param() }); }
    }
    return { Ctx, joues };
  }
  /** Le panneau avec ses réglages retouchés et un WebAudio factice. */
  const charge = (mod, audio) => {
    const s = fixtureState();
    if (mod) mod(s.settings);
    if (audio) s.__win = { AudioContext: audio.Ctx };
    return loadApp(s, SOIR, ['S', 'VIEWS', 'SONS', 'notesDuPack', 'chime', 'unlockAudio']);
  };
  /** Les voix jouées : les oscillateurs dont le gain va à la sortie, pas les vibratos. */
  const voix = a => a.joues.filter(o => o.vers && o.vers.vers && o.vers.vers.nom === 'sortie');
  /** Les vibratos : des oscillateurs dont le gain module une fréquence. */
  const vibratos = a => a.joues.filter(o => o.vers && o.vers.vers && o.vers.vers.pts);

  t('ENH-495 : sans réglage, le carillon d\'origine, note pour note', () => {
    const a = audioFactice(), g = charge(null, a);
    assert.equal(g.S.settings.sons, 'classique', 'valeur par défaut');
    g.unlockAudio(); g.chime();
    const v = voix(a);
    assert.deepEqual(v.map(o => o.depart), [0, .22, .44, .9, 1.12, 1.34]);
    assert.deepEqual(v.map(o => o.frequency.pts[0][1]), [660, 880, 1100, 660, 880, 1100]);
    assert.ok(v.every(o => o.type === 'sine' && Math.abs(o.fin - o.depart - .22) < 1e-9), 'sinus de 0,22 s');
  });

  t('ENH-495 : le pack UwU joue ses bips aigus, ses glissandos et son vibrato', () => {
    const a = audioFactice(), g = charge(s => { s.sons = 'uwu'; }, a);
    g.unlockAudio(); g.chime();
    const v = voix(a);
    assert.ok(v.length >= 6, 'une petite mélodie, pas un bip seul');
    assert.ok(v.some(o => o.type === 'triangle'), 'un timbre autre que le carillon');
    assert.ok(v.some(o => o.frequency.pts.some(p => p[0] === 'exp')), 'au moins un glissando');
    assert.ok(vibratos(a).length > 0, 'un vibrato branché sur une fréquence');
    assert.ok(Math.max(...v.map(o => o.frequency.pts[0][1])) >= 2000, 'des bips très aigus');
    assert.notDeepEqual(g.notesDuPack('uwu'), g.notesDuPack('classique'));
  });

  t('ENH-495 : chaque pack reste audible sans agresser', () => {
    const g = charge();
    for (const [k, p] of Object.entries(g.SONS)) {
      assert.ok(p.nom, k + ' a un nom');
      for (const n of p.notes) {
        assert.ok(n.vol > 0 && n.vol <= .3, `${k} : volume ${n.vol}`);
        if (!n.ech) for (const f of [n.f, ...(n.glisse || []).map(x => x[0])]) assert.ok(f >= 100 && f <= 5000, `${k} : ${f} Hz`);
        assert.ok((n.glisse || []).every(x => x[1] > 0 && x[1] <= n.dur), `${k} : glissando dans la note`);
      }
      assert.ok(Math.max(...p.notes.map(n => n.t + n.dur)) <= 2.5, k + ' : court');
    }
  });

  t('ENH-495 : son coupé, aucun pack ne joue ; un pack inconnu retombe sur le carillon', () => {
    const a = audioFactice(), g = charge(s => { s.sons = 'uwu'; s.muet = true; }, a);
    g.unlockAudio(); g.chime();
    assert.equal(a.joues.length, 0);
    const b = audioFactice(), h = charge(s => { s.sons = 'zzz'; }, b);
    h.unlockAudio(); h.chime();
    assert.deepEqual(voix(b).map(o => o.frequency.pts[0][1]), [660, 880, 1100, 660, 880, 1100]);
  });

  t('ENH-495 : Réglages › Affichage propose les packs, le choix courant coché, et un bouton Écouter', () => {
    const h = lu(charge(s => { s.sons = 'uwu'; }).VIEWS.settings());
    assert.match(h, /<select id="sSons" data-set="sons">/);
    assert.match(h, /<option value="classique" >Classique<\/option>/);
    assert.match(h, /<option value="uwu" selected>UwU<\/option>/);
    assert.match(h, /id="sonsEcoute"/);
  });

  /* ENH-498 : le pack Kawaii joue de vrais sons, fichiers de l'extension. */
  const fs = require('fs'), path = require('path');
  const DOSSIER = path.join(__dirname, '..', 'src', 'minuteurs', 'sons-kenney');
  /** sons.js seul, avec un fetch factice qui note les chemins demandés. */
  const module_ = () => {
    const demandes = [];
    const fetch = async url => { demandes.push(url); return { arrayBuffer: async () => fs.readFileSync(path.join(__dirname, '..', url)) }; };
    const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'minuteurs', 'sons.js'), 'utf8').replace(/^export /gm, '');
    const m = new Function('fetch', src + '\nreturn { SONS, notesDuPack, prepareNotes, joueNotes };')(fetch);
    m.demandes = demandes;
    return m;
  };
  /** Un contexte qui « décode » un fichier en sa taille et retient les lectures. */
  const ctxEch = () => {
    const lus = [], noeud = x => Object.assign({ connect(n) { return n; } }, x);
    return { lus, currentTime: 10, destination: noeud({}), decodeAudioData: async b => ({ octets: b.length }),
      createGain: () => noeud({ gain: { value: 0 } }),
      createBufferSource: () => { const s = noeud({ start(at) { lus.push([s.buffer, at]); } }); return s; } };
  };

  t('ENH-498 : chaque son du pack Kawaii est livré avec la licence CC0 de Kenney', () => {
    const m = module_();
    const noms = m.notesDuPack('kawaii').map(n => n.ech);
    assert.ok(noms.length >= 4 && noms.every(Boolean), 'un pack d\'échantillons');
    for (const n of noms) assert.ok(fs.existsSync(path.join(DOSSIER, n + '.ogg')), n + '.ogg');
    const lic = fs.readFileSync(path.join(DOSSIER, 'License.txt'), 'utf8');
    assert.match(lic, /Creative Commons Zero, CC0/);
    assert.match(lic, /Kenney/);
  });

  ta('ENH-498 : Kawaii décode ses sons une seule fois, puis les joue à leur heure', async () => {
    const m = module_(), ctx = ctxEch(), notes = m.notesDuPack('kawaii');
    const attente = m.prepareNotes(ctx, notes);
    assert.ok(attente, 'le premier son attend le décodage');
    await attente;
    assert.equal(m.demandes.length, new Set(notes.map(n => n.ech)).size, 'un fichier lu une fois');
    assert.ok(m.demandes.every(u => /^src\/minuteurs\/sons-kenney\/\w+\.ogg$/.test(u)), 'fichiers de l\'extension, jamais un serveur');
    assert.equal(m.prepareNotes(ctx, notes), null, 'ensuite, rien à attendre');
    m.joueNotes(ctx, notes);
    assert.deepEqual(ctx.lus.map(l => l[1]), notes.map(n => 10 + n.t));
    assert.ok(ctx.lus.every(l => l[0] && l[0].octets > 0), 'chaque lecture a son son décodé');
  });

  t('ENH-498 : Réglages propose Kawaii', () => {
    const h = lu(charge(s => { s.sons = 'kawaii'; }).VIEWS.settings());
    assert.match(h, /<option value="kawaii" selected>Kawaii<\/option>/);
  });
};
