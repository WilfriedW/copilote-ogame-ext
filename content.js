(() => {
  // Marqueur de présence : l'extension s'en sert pour savoir si cet onglet a
  // déjà son script avant d'en réinjecter un, et ne jamais en empiler deux.
  if (window.__copilote) return;
  window.__copilote = 1;
  /* Ce marqueur ne tient que dans un monde : recharger l'extension sans
     recharger la page donne au script neuf un monde neuf, où il est seul, et
     l'ancien continue pourtant de battre dans le sien. Les deux partagent le
     document : c'est par là qu'ils s'annoncent, tout en bas de ce fichier.
     Jusque-là, on est vivant. */
  let vivant = true;

  const meta = n => document.querySelector(`meta[name="ogame-${n}"]`)?.content;

  /* Les pages du jeu que le copilote connaît : celles où ses propres liens
     mènent. Tout le reste — alliance, messages, boutique, et ce que le jeu
     ajoutera — ne reçoit rien. Une liste d'autorisés ne se contourne pas, là
     où une liste d'interdits se contourne en nommant la page autrement. */
  const PAGES_COPILOTE = ['overview', 'supplies', 'facilities', 'research', 'shipyard',
    'defenses', 'fleetdispatch', 'galaxy', 'movement', 'lfbuildings', 'lfresearch'];

  /**
   * La page ouverte, lue une seule fois pour tout le script.
   * Le jeu la nomme dans `component`, et dans `page` sur ses pages anciennes.
   * Une URL qui en nomme plusieurs ne se tranche pas : le serveur pourrait
   * retenir l'autre, et nous dessinerions sur une page que nous croyons être
   * une autre. On ne devine pas, on se tait.
   * @returns {string} le nom de la page, ou '' si l'URL n'en désigne pas une seule
   */
  function pageCourante() {
    const qs = new URLSearchParams(location.search);
    const vues = qs.getAll('component').concat(qs.getAll('page'))
      .map(v => String(v).trim().toLowerCase())
      /* `standalone` est le cadre de la page Empire, comme `ingame` celui des
         autres (ENH-430) : la compter laissait la page Empire sans nom, et le
         relevé ne pouvait pas savoir qu'il l'avait lue. */
      .filter(v => v && v !== 'ingame' && v !== 'standalone');
    return vues.length === 1 ? vues[0] : '';
  }
  const clean = s => String(s || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

  /**
   * Maps a timer to its game queue so the same countdown read on two pages merges.
   * @param {string|null} techId technology id when known
   * @param {string} where production box id or page component
   * @returns {string} research | lfbuilding | lfresearch | shipyard | building
   */
  let prodWarned = false; // le message « sans tableau reconnu » ne sort qu'une fois par état
  function queueOf(techId, where) {
    const id = +techId || 0;
    if (OG_TECH[techId] || /research/i.test(where) && !/lf/i.test(where)) return 'research';
    if (id >= 11000) return lfQueue(id);
    if (/lfresearch/i.test(where)) return 'lfresearch';
    if (/lfbuilding/i.test(where)) return 'lfbuilding';
    if (/shipyard|defense|defence/i.test(where) || (id >= 200 && id < 600)) return 'shipyard';
    return 'building';
  }

  /* La lune d'une planète vit dans la même tuile de la liste : son lien porte
     son identifiant de jeu, son infobulle son nom et ses cases. Lue sur toutes
     les pages, elle dit qu'une lune existe sans qu'on l'ait ouverte (ENH-184). */
  const SEL_LUNE = 'a.moonlink';
  // la liste des planètes du jeu, colonne de droite, dans l'ordre du joueur
  const SEL_PLANETES = '#planetList .smallplanet';
  /* L'encadré du chantier spatial, présent sur la Vue d'ensemble, le Chantier et la Défense. */
  const SEL_FILE_CHANTIER = '#productionboxshipyardcomponent';
  /* La Galaxie (ENH-394), relevée sur s284-fr le 2026-12-07 : le système
     affiché dans ses deux champs, une rangée par position, un lien sur une
     position explorable, une icône grise à infobulle sur une position qui attend. */
  const GALAXIE = { galaxie: '#galaxy_input', systeme: '#system_input', rangee: '#galaxyRow',
    libre: 'a.planetDiscover', attente: '.planetDiscoverUnavailable' };
  /* ENH-697 : le Scanner d'anomalies (`component=orion`), relevé sur s284-fr le
     2026-12-22. `gain` est la classe que le jeu pose sur l'icône du menu, sur
     toutes ses pages, quand une récompense attend d'être encaissée. */
  const ORION = { menu: '#menuTable .menuImage.iascanner', gain: 'iascanner_claimable',
    lithium: '#lithiumAmount, .orionLithiumAmount', reservoir: '.orionLithiumStorageCapacity',
    sansFlotte: '#orionTabs .orionTabIndicator[data-tab="missions"]', limite: '#orionMission .missionLimit',
    places: '#anomalyDiscoveryUsage', coutScan: '#scanCostValue', liste: '#scannerResultHolder',
    fiche: '#scannerResultHolder .scannerResultCard' };
  /* La page Ferrailleur (Marchand, `action=scrap`), relevée le 2026-12-03 :
     son cadre, une liste de cases par onglet, l'onglet ouvert, l'offre. */
  /* ISS-581 : une page Flotte sans aucun vaisseau n'a aucune case à lire ; le
     jeu le dit dans son script (liste vide) ou dans son avertissement. Sans ce
     signe, le compte d'avant restait, et Expé. proposait une flotte partie. */
  const FLOTTE_VIDE = { avertissement: '#fleet1 #warning', script: /\bshipsOnPlanet\s*=\s*\[\s*\]/ };
  /** Les vaisseaux que montrent les cases de la page Flotte ou du chantier, par identifiant du jeu. */
  function vaisseauxLus() {
    const o = {};
    document.querySelectorAll('[data-technology]').forEach(el => {
      const id = +el.dataset.technology;
      if (id < 200 || id >= 300) return;
      const a = el.querySelector('.amount[data-value]') || el.querySelector('.level[data-value]');
      if (a) o[id] = +a.dataset.value || 0;
    });
    return o;
  }
  /** La page Flotte dit qu'il n'y a aucun vaisseau (ISS-581) : son avertissement, ou la liste vide de ses scripts. */
  function flotteVideLue() {
    return !!document.querySelector(FLOTTE_VIDE.avertissement)
      || [...document.querySelectorAll('script')].some(sc => FLOTTE_VIDE.script.test(sc.textContent || ''));
  }
  const FERRAILLE = { hote: 'div_scrap', vaisseaux: 'js_anythingSliderShips', defense: 'js_anythingSliderDefense',
    cases: '.item[data-technology-id]', ongletDefense: '.scrap_defense.selected', offre: '.js_scrap_offer_amount',
    champ: 'ship_' };
  /** Les cases d'un onglet du Ferrailleur : identifiant du jeu et quantité à quai, ou null hors de la page. */
  function casesFerraille(liste) {
    const ul = document.getElementById(FERRAILLE[liste]);
    if (!ul) return null;
    return [...ul.querySelectorAll(FERRAILLE.cases)]
      .map(e => ({ id: String(e.dataset.technologyId), n: parseInt(String(e.dataset.quantity || '').replace(/[^\d]/g, ''), 10) || 0 }));
  }
  function luneDeTuile(sp) {
    const a = sp.querySelector(SEL_LUNE);
    if (!a) return null;
    const id = luneLien(a.getAttribute('href') || a.href);
    if (!id) return null;
    const tip = clean(a.dataset.tooltipTitle || a.getAttribute('title') || '');
    return { id, name: luneNom(tip), cases: casesTuile(tip) };
  }

  /**
   * Reads what the current OGame page already displays. Never clicks, never requests.
   * @returns {object|null} snapshot, or null outside the game
   */
  /**
   * La page Empire du jeu, quand le joueur l'ouvre (ENH-412) : le jeu écrit
   * toutes ses planètes dans un script de la page. On lit ce texte, rien
   * n'est exécuté ni demandé au serveur.
   * @returns {object|null} ce que rend `ogEmpire`, ou null hors de cette page
   */
  function lireEmpire() {
    if (new URLSearchParams(location.search).get('component') !== 'empire') return null;
    for (const sc of document.querySelectorAll('script')) {
      const e = ogEmpire(sc.textContent);
      if (e && e.planets.length) return e;
    }
    return null;
  }

  /* ISS-716 : le dernier compte de vaisseaux lu ici, et depuis quand il vaut. */
  let solLu = null;
  /* ISS-730 : la liste des vols lue ici, et depuis quand elle vaut. */
  let volsLus = null;
  /* Le compteur « Expéditions 2/5 » de la page Flotte vieillit de même. */
  let slotsLus = null;
  /* ENH-734 : la barre d'objets lue ici, et depuis quand : le temps restant qu'elle écrit vaut de cette heure-là. */
  let objetsLus = null;
  function snapshot() {
    const planetId = meta('planet-id');
    if (!planetId) return null;
    const component = pageCourante();

    const levels = {};
    document.querySelectorAll('li.technology[data-technology]').forEach(li => {
      const v = li.querySelector('.level[data-value]');
      if (v) levels[li.dataset.technology] = +v.dataset.value || 0;
    });

    const raw = id => {
      const e = document.getElementById('resources_' + id);
      return e && e.dataset.raw != null ? +e.dataset.raw : null;
    };

    const planets = [...document.querySelectorAll(SEL_PLANETES)].map(sp => {
      const link = sp.querySelector('.planetlink');
      const tip = link ? (link.dataset.tooltipTitle || link.getAttribute('title') || '') : '';
      const txt = clean(tip);
      const temps = [...txt.matchAll(/(-?\d+)\s*°C/g)].map(m => +m[1]);
      /* La même infobulle porte le diamètre et les emplacements. */
      const c = casesTuile(txt);
      return {
        id: (sp.id || '').replace('planet-', ''),
        name: clean(sp.querySelector('.planet-name')?.textContent),
        coords: clean(sp.querySelector('.planet-koords')?.textContent).replace(/[\[\]]/g, ''),
        tmax: temps.length ? Math.max(...temps) : null,
        cases: c,
        lune: luneDeTuile(sp),
        /* La planète mère, que le jeu signale pour son aide en ligne : l'ordre
           par éloignement (ENH-353) part d'elle. */
        ...(link && link.dataset.ipiHint === 'ipiPlanetHomeplanet' ? { mere: true } : {})
      };
    }).filter(p => p.id);

    const timers = [];
    document.querySelectorAll('[data-end]').forEach(el => {
      let end = +el.dataset.end;
      if (!end) return;
      if (end > 1e12) end = Math.round(end / 1000);
      if (end * 1000 < Date.now()) return;
      const box = el.closest('[id^="productionbox"]');
      const li = el.closest('[data-technology]');
      let techId = li?.dataset.technology || box?.querySelector('[data-technology]')?.dataset.technology || null;
      if (!techId) {
        const a = box?.querySelector('a[href*="openTech="]');
        if (a) techId = new URL(a.href, location.href).searchParams.get('openTech');
      }
      /* La Vue d'ensemble ne nomme la technologie que dans son bouton
         d'annulation (ENH-430) : sans elle, le relevé « Empire d'abord », qui
         lit les files là, ne savait plus quel chantier finissait. La ligne
         du minuteur d'abord, l'encadré ensuite. */
      if (!techId) {
        const c = (el.closest('table') || box)?.querySelector('[onclick*="cancel"]');
        techId = c ? ogTechAnnulee(c.getAttribute('onclick')) : null;
      }
      /* Un compte à rebours hors de toute file n'est pas un chantier : après
         une attaque, celui de l'épave (trois jours) passait pour une
         construction, et le plan croyait la planète occupée jusque-là. */
      if (!techId && !box && !li) return;
      const tipEl = techId ? document.querySelector(`[data-technology="${techId}"][data-tooltip-title]`) : null;
      const tipName = clean(String(tipEl?.dataset.tooltipTitle || '').split(/<br\s*\/?>|\n/i)[0]);
      const label = (techId && OG_NAMES[techId]) || tipName
        || clean(box?.querySelector('th, h3, .header')?.textContent).slice(0, 60) || 'Construction';
      const type = queueOf(techId, box ? box.id : component);
      timers.push({ end, techId, type, label, planetId: OG_TECH[techId] ? null : planetId });
    });

    /* Formes de vie : la liste donne le niveau et l'état de chaque case, et le
       panneau de détail — ouvert par le joueur lui-même — donne le coût exact
       du niveau suivant et sa durée, bonus compris. On ne clique sur rien. */
    const lf = {};
    document.querySelectorAll('li.technology[data-technology]').forEach(li => {
      const id = +li.dataset.technology;
      if (id < 11000) return;
      /* Le nom vient de l'étiquette de la tuile, comme pour lireTuile : le jeu
         l'y écrit dans la langue du joueur, et il nomme les quatre espèces là
         où notre table ne connaît que les Humains. Le panneau de détail ne
         nomme que la case ouverte — onze sur douze restaient « Forme de vie
         12103 » sous les yeux du joueur. */
      lf[id] = {
        lvl: +(li.querySelector('.level[data-value]')?.dataset.value) || 0,
        // valeur de frontière : plafonnée comme le nom que reçoit prioDrain
        nom: clean(String(li.getAttribute('aria-label') || '').split('(')[0]).slice(0, 80) || undefined,
        state: lfState(li.dataset.tooltipTitle),
        /* ISS-570 : la case que le jeu marque en chantier. Le minuteur de la
           file ne la nomme pas toujours ; sans elle, la ferme qui monte ne
           servait pas les affamés et la carte invitait à la relancer. */
        monte: li.dataset.status === 'active' || undefined,
        /* ISS-377 : la phrase du jeu, que le panneau cite telle quelle ; vide,
           elle efface celle d'un relevé d'avant à la fusion. */
        raison: lfRaisonPop(li.dataset.tooltipTitle) || undefined
      };
    });
    // Être passé sur une page vide est une information : la file demande un
    // bâtiment que le joueur n'a pas, il n'y a rien à relever.
    const lfPage = /lfbuildings/i.test(component) ? 'lfbuilding'
      : /lfresearch/i.test(component) ? 'lfresearch' : null;
    /* ISS-619 : la grille de la page lue, sa file fait foi. Une case que la
       page ne montre plus a été réinitialisée, ou vient de l'ancienne forme
       de vie. Sans tuile de la file (panneau de détail seul), rien n'est complet. */
    const lfComplet = lfPage && Object.keys(lf).some(id => lfQueue(id) === lfPage) ? { [lfPage]: true } : null;
    const grilleLf = new Set(Object.keys(lf));

    const det = document.getElementById('technologydetails');
    const detId = det ? +det.dataset.technologyId : 0;
    if (detId >= 11000) {
      const cost = [0, 0, 0];
      det.querySelectorAll('.costs li.resource[data-value]').forEach(c => {
        const j = lfRes(c.className);
        if (j >= 0) cost[j] = +c.dataset.value || 0;
      });
      lf[detId] = Object.assign(lf[detId] || {}, {
        name: clean(det.querySelector('h3')?.textContent),
        eff: lfEffect(det.textContent),
        next: +(det.querySelector('.information .level[data-value]')?.dataset.value) || 0,
        cost,
        secs: lfSecs(det.querySelector('.build_duration time[datetime]')?.getAttribute('datetime'))
      });
      /* ISS-758 : le jeu montre le détail d'une recherche qu'aucune case ne
         tient (niveau 0, « Rechercher » grisé). Ses prix servent, mais seule la
         grille dit ce qui est dans les cases. */
      if (!grilleLf.has(String(detId))) lf[detId].horsGrille = true;
    }

    const ships = {};
    /* La page Ferrailleur dit aussi ce qui est à quai, type par type : après
       une vente, c'est elle qui sait, et le panneau comptait encore les
       vaisseaux vendus tant que la page Flotte n'était pas rouverte. */
    const surFerraille = !!document.getElementById(FERRAILLE.hote);
    if (/fleetdispatch|shipyard/i.test(component)) {
      Object.assign(ships, vaisseauxLus());
    } else if (surFerraille) {
      for (const c of casesFerraille('vaisseaux') || []) { const id = +c.id; if (id >= 200 && id < 300) ships[id] = c.n; }
    }
    const flotteVide = /fleetdispatch/i.test(component) && !Object.keys(ships).length && flotteVideLue();

    /* La page Défense se lit comme le chantier : même balisage, identifiants
       400 à 499. Rien n'est publié tant qu'elle n'a pas été ouverte, pour que
       « aucune défense » se distingue de « page jamais ouverte » — c'est la
       différence qui décide entre satellites et centrale.
       Chaque type se compte à part : un tas d'un seul type est gratuit à
       percer, et savoir lequel manque demande de les distinguer. Le total
       reste publié, c'est lui que lisent les pages qui ne veulent qu'un oui
       ou non. */
    let def = null, defs = null, missiles = null;
    if (/defen[cs]e/i.test(component)) {
      def = 0; defs = {};
      document.querySelectorAll('[data-technology]').forEach(el => {
        const id = +el.dataset.technology;
        const mis = OG_MISSILES[id];
        if (!mis && (id < 400 || id >= 500)) return;
        const a = el.querySelector('.amount[data-value]') || el.querySelector('.level[data-value]');
        if (!a) return;
        const n = +a.dataset.value || 0;
        /* ENH-621 : les missiles se comptent à part, hors du total de défense. */
        if (mis) { (missiles = missiles || {})[mis] = n; return; }
        def += n;
        const k = OG_DEF[id];
        if (k) defs[k] = n;
      });
    }
    const ferDefense = def == null && surFerraille ? casesFerraille('defense') : null;
    if (ferDefense && ferDefense.length) {
      def = 0; defs = {};
      for (const c of ferDefense) { const k = OG_DEF[+c.id]; if (!k) continue; def += c.n; defs[k] = c.n; }
    }

    /* Les mouvements de flotte, miens et hostiles, tels que le jeu les affiche
       déjà : l'encart des événements (vue d'ensemble, quand le joueur l'ouvre)
       et la page Mouvements de flotte. Aucune requête : ce que le jeu n'a pas
       chargé lui-même n'est pas lu.

       Le camp se lit sur le compte à rebours de l'encart — `hostile`,
       `friendly`, `neutral` ; la page Mouvements ne montre que les miens. Une
       rangée `partnerInfo` détaille un participant d'une attaque groupée déjà
       comptée par sa rangée de tête : la compter aussi doublerait l'attaque. */
    const moves = [], seen = new Set(), rangs = [];
    document.querySelectorAll('[data-mission-type][data-arrival-time]').forEach(el => {
      if (el.classList && el.classList.contains('partnerInfo')) return;
      const arrival = +el.dataset.arrivalTime;
      rangs.push([el.id || el.dataset.fleetId || '', arrival, el.dataset.returnFlight || ''].join('|'));
      if (!arrival || arrival * 1000 < Date.now()) return;
      const ret = /^(true|1)$/i.test(el.dataset.returnFlight || '');
      const q = sel => { try { return el.querySelector(sel); } catch (e) { return null; } };
      const coords = sel => (clean(q(sel)?.textContent).match(/\d+:\d+:\d+/) || [''])[0];
      const nom = sel => clean(q(sel)?.textContent).replace(/\[?\d+:\d+:\d+\]?/, '').trim().slice(0, 40) || null;
      const mission = +el.dataset.missionType;
      const cdCls = [q('.countDown')?.className, q('.countDown span')?.className, el.className].filter(Boolean).join(' ');
      const camp = /\bhostile\b/.test(cdCls) ? 'hostile' : /\bneutral\b/.test(cdCls) ? 'neutral' : 'own';
      /* Le détail : le tableau de la page Mouvements, sinon l'infobulle de
         l'icône dans l'encart. Les deux portent le même balisage. */
      const tab = q('table.fleetinfo');
      const tip = q('.icon_movement .tooltip, .icon_movement_reserve .tooltip, .icon_movement [title], .icon_movement_reserve [title]');
      const det = ogFleetDetail(tab ? tab.outerHTML : tip ? (tip.getAttribute('data-tooltip-title') || tip.getAttribute('title') || '') : '');
      const origin = coords('.coordsOrigin, .originCoords, .origin'), dest = coords('.destCoords, .destinationCoords, .destination');
      /* ENH-400 : une lune a les coordonnées de sa planète ; seule l'icône de
         la cellule les distingue. Une attaque sur la lune ne vise ni le stock
         ni les vaisseaux de la planète. */
      const estLune = sel => /\bmoon\b/.test(q(sel)?.className || '');
      const destLune = estLune('.destFleet figure.planetIcon, .destinationPlanet figure.planetIcon');
      const originLune = estLune('.originFleet figure.planetIcon, .originPlanet figure.planetIcon');
      const key = `${mission}|${arrival}|${ret}|${origin}|${dest}|${destLune}|${camp}`;
      if (seen.has(key)) return;
      seen.add(key);
      const id = (String(el.id || el.dataset.fleetId || '').match(/\d+/) || [null])[0];
      moves.push({ id, mission, ret, arrival, camp, hostile: camp === 'hostile', origin, dest,
        originName: nom('.originFleet, .originPlanet'), destName: nom('.destFleet, .destinationPlanet'),
        ships: det.ships, cargo: det.cargo, detailConnu: det.connu,
        ...(destLune ? { destLune: true } : {}), ...(originLune ? { originLune: true } : {}) });
    });
    /* L'encart des événements, quand il est là, dit TOUT ce qui vole : ce qu'il
       ne montre plus est arrivé ou rappelé. Le témoin d'attaque du jeu se lit
       sur toutes les pages : `noAttack` veut dire qu'aucune flotte hostile ne
       vole vers moi, même encart fermé. */
    /* ISS-730 : un encart sans aucune rangée sous un bandeau qui annonce des
       missions n'est pas chargé : le croire viderait la liste des vols. */
    const annonce = +(/(\d+)\s*Missions?\s*:/i.exec(clean(document.querySelector('#eventboxFilled')?.textContent)) || [])[1] || 0;
    const eventList = !!document.querySelector('#eventContent') && !(annonce && !rangs.length);
    const aa = document.querySelector('#attack_alert');
    const alerteJeu = aa ? !/\bnoAttack\b/.test(aa.className || '') : null;

    const slotTxt = clean(document.querySelector('#slots, .fleetStatus')?.textContent);
    /* Trois chiffres au plus : le jeu n'en affiche jamais davantage ici, et ce
       texte porte des chaînes écrites par d'autres joueurs. Un nombre absurde
       n'entre donc pas dans le stockage, où il servirait de borne de boucle. */
    const fm = slotTxt.match(/Flottes?\s*:?\s*(\d{1,3})\s*\/\s*(\d{1,3})/i), em = slotTxt.match(/Exp\S*\s*:?\s*(\d{1,3})\s*\/\s*(\d{1,3})/i);
    const slots = (fm || em) ? { fleet: fm ? [+fm[1], +fm[2]] : null, expo: em ? [+em[1], +em[2]] : null } : null;

    const bodyText = document.body.textContent; // une seule lecture par passage : le corps d'une page OGame est lourd
    const artTxt = clean(bodyText.match(/Art[ée]facts?\s+collect[ée]s?\s*:?\s*[\d.]+\s*\/\s*[\d.]+/i)?.[0]);
    const artefacts = artTxt ? +artTxt.match(/:?\s*([\d.]+)\s*\//)[1].replace(/\./g, '') : null;

    /* Le panneau se repère par ses deux libellés, sans sélecteur : on prend le
       plus petit bloc qui porte les deux, une rangée par ligne, cellules par tabulation. */
    let prodPanel = null;
    if (/Facteur de production/i.test(bodyText) && /Total par heure/i.test(bodyText)) {
      /* On part des éléments qui portent « Total par heure » (XPath natif, sans
         lire le texte de chaque bloc), et pour chacun on remonte jusqu'au
         premier ancêtre qui porte aussi « Facteur de production ». On garde le
         plus petit bloc trouvé.

         Prendre la première ancre et s'arrêter là suffisait tant que le libellé
         n'apparaissait qu'une fois. S'il apparaît ailleurs — infobulle, gabarit
         caché —, la remontée atteint un ancêtre énorme, parfois le corps, et on
         publierait des lignes sans rapport : le moteur se nourrirait de chiffres
         faux au lieu de ne rien lire. La casse est neutralisée des deux côtés
         pour la même raison : une majuscule changée par le jeu ferait perdre le
         panneau en silence. */
      const bas = (s) => `translate(${s}, 'ABCDEFGHIJKLMNOPQRSTUVWXYZÀÂÉÈÊËÎÏÔÙÛÜÇ', 'abcdefghijklmnopqrstuvwxyzàâéèêëîïôùûüç')`;
      const ancres = document.evaluate(`//*[text()[contains(${bas('.')}, 'total par heure')]]`,
        document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
      let blk = null;
      for (let i = 0; i < ancres.snapshotLength; i++) {
        let b = ancres.snapshotItem(i);
        b = b.closest('table') || b;
        while (b && !/Facteur de production/i.test(b.textContent)) b = b.parentElement;
        if (b && (!blk || b.textContent.length < blk.textContent.length)) blk = b;
      }
      const rows = blk ? [...blk.querySelectorAll('tr')].map(r => [...r.children].map(c => clean(c.textContent)).join('\t')).filter(Boolean) : [];
      // Pas de tableau reconnu : on ne publie rien (un textContent à plat ne se découpe pas).
      if (rows.length) { prodPanel = (clean(blk.textContent.match(/Facteur de production\s*:?\s*\d+\s*%/i)?.[0]) + '\n' + rows.join('\n')).slice(0, 20000); prodWarned = false; }
      else if (!prodWarned) { prodWarned = true; console.debug('[copilote] panneau de production sans tableau reconnu'); }
    } else prodWarned = false;

    /* Les rapports d'expédition, quand le joueur ouvre lui-même sa messagerie.
       Rien d'autre n'y est lu : un message dont le titre ne parle pas
       d'expédition, ou qui ne porte pas de coordonnées en position 16, est
       ignoré. Le texte est borné et ne sert qu'à une comparaison de mots dans
       le panneau — jamais réinjecté tel quel dans une page. La date se lit
       sur son écriture serveur, celle que `poseHeure` garde quand elle a déjà
       traduit l'heure. */
    let expoMsgs = null, expoRetours = null;
    if (component === 'messages') {
      const dec = decalageServeur();
      expoMsgs = []; expoRetours = [];
      const brut = el => { const r = el.querySelector('.rawMessageData'); return n => (r && r.getAttribute('data-raw-' + n)) || null; };
      const dateDe = el => {
        const t = +brut(el)('timestamp');
        if (t > 0) return t * 1000;
        for (const n of el.querySelectorAll('*')) {
          if (n.children.length) continue;
          const m = DATE_JEU.exec((n.dataset && n.dataset.cpSrv) || (n.textContent || '').trim());
          if (m && dec != null) return epochDeDate(m, dec) * 1000;
        }
        return null;
      };
      document.querySelectorAll('[data-msg-id]').forEach(el => {
        if (expoMsgs.length + expoRetours.length >= 50) return;
        const id = String(el.getAttribute('data-msg-id') || '').replace(/\D/g, '').slice(0, 20);
        const titre = clean(el.querySelector('.msgTitle, .msg_title')?.textContent);
        /* ISS-732 : « Retour d'une flotte » dit ce que la soute a livré, même
           quand aucune page n'a été relue pendant le vol retour. */
        if (id && /retour d.une flotte/i.test(titre)) {
          const corps = el.querySelector('.msgContent, .msg_content'), bulle = corps && corps.querySelector('[data-tooltip-title]');
          const at = dateDe(el), r = ogRetourExpo({ cargo: brut(el)('cargo'), de: brut(el)('targetplanetcoordinates'),
            corps: clean(corps && corps.textContent), flotte: bulle && bulle.getAttribute('data-tooltip-title') });
          if (at && r) expoRetours.push({ id, at, ...r });
          return;
        }
        if (!id || !/exp[ée]dition/i.test(titre)) return;
        const coords = ((titre + ' ' + clean(el.textContent).slice(0, 300)).match(/\[(\d+:\d+:16)\]/) || [])[1];
        if (!coords) return;
        const at = dateDe(el);
        const corps = el.querySelector('.msgContent, .msg_content');
        const texte = clean((corps || el).textContent).slice(0, 800);
        const rapport = ogRapportExpo(brut(el));
        if (at && texte) expoMsgs.push({ id, at, coords, texte, ...(rapport ? { rapport } : {}) });
      });
    }

    /* ENH-629 : les rapports d'espionnage du joueur, quand il ouvre sa
       messagerie. Chacun porte un bloc caché dont les attributs disent la
       planète visée, son joueur, la valeur de sa défense et de sa flotte, et
       si le jeu les a masquées faute de sondes (relevé sur s284-fr le
       2026-12-19). Les alertes « flotte étrangère repérée » n'ont pas
       `data-raw-hiddendef` : elles ne sont pas prises. */
    const espions = component === 'messages' ? lireEspionnages() : null;

    const unique = [];
    for (const t of timers) {
      const i = unique.findIndex(u => u.type === t.type && Math.abs(u.end - t.end) <= 5);
      if (i < 0) unique.push(t);
      else if (!unique[i].techId && t.techId) unique[i] = t;
    }
    for (const m of moves) {
      if (!m.ret) continue;
      if (unique.some(u => u.type === 'fleet' && Math.abs(u.end - m.arrival) <= 5)) continue;
      unique.push({ end: m.arrival, techId: null, type: 'fleet', label: 'Retour ' + (m.mission === 15 ? "d'expédition" : (OG_MISSIONS[m.mission] ? '(' + OG_MISSIONS[m.mission] + ')' : 'de flotte')), mission: m.mission, planetId: null });
    }

    const now = Date.now(), ouverte = Math.round(performance.timeOrigin) || undefined;
    /* La page Empire porte ses vaisseaux dans un script qui ne change jamais :
       son compte vaut du chargement, comme celui d'une page Flotte. */
    solLu = ogDateSol(solLu, JSON.stringify([ships, flotteVide]), ouverte, now);
    volsLus = ogDateVols(volsLus, rangs, ouverte, now);
    slotsLus = ogDateSol(slotsLus, JSON.stringify(slots), ouverte, now);
    const barre = component === 'overview' ? document.getElementById('buffBar') : null, objets = barre ? slotsExpoBoost(barre.innerHTML) : null;
    objetsLus = ogDateSol(objetsLus, JSON.stringify(objets), ouverte, now);
    /* À la minute : le compte à rebours du jeu ferait bouger la fin d'une
       seconde à chaque lecture, et le relevé repartirait pour rien. */
    const minute = x => Math.round(x / 60e3) * 60e3;
    const slotsBoost = objets && { at: objetsLus.at, liste: objets.map(o => {
      const fin = minute(objetsLus.at + o.reste * 1000);
      return { n: o.n, fin, debut: o.duree ? fin - o.duree * 1000 : 0 };
    }) };

    return {
      at: now,
      solAt: solLu.at,
      volsAt: volsLus.at,
      slotsAt: slotsLus.at,
      /* L'âge de la page : un onglet resté ouvert ne doit pas rendre à une file
         la fin qu'un objet a avancée depuis. */
      ouverte,
      component,
      meta: {
        uni: meta('universe-name'),
        eco: +meta('universe-speed') || null,
        fleet: +meta('universe-speed-fleet-peaceful') || null,
        cls: OG_CLASS[meta('player-characterclass-id')] || null,
        host: meta('universe') || location.host,
        playerId: meta('player-id') || null
      },
      planetId,
      planetName: meta('planet-name'),
      coords: meta('planet-coordinates'),
      planetType: meta('planet-type'),
      levels,
      stock: { m: raw('metal'), c: raw('crystal'), d: raw('deuterium') },
      energy: raw('energy'),
      /* ISS-672 : la Vue d'ensemble montre les objets actifs de la planète, et
         c'est là que le joueur les allume. Une barre sans boosteur d'énergie
         ne conclut rien : seule la page Empire dit qu'il n'y en a pas. */
      boostE: component === 'overview' ? boosteurEnergie(document.getElementById('buffBar')?.innerHTML) : null,
      planets,
      ships,
      flotteVide: flotteVide || undefined,
      def,
      defs,
      missiles: missiles || undefined,
      moves,
      // La page lue, pour que le panneau sache quel arrêt de son relevé vient d'arriver.
      page: component,
      movePage: /movement/i.test(component),
      eventList,
      alerteJeu,
      artefacts,
      prodPanel,
      expoMsgs,
      expoRetours,
      espions,
      /* Le lien que le jeu affiche vers « Paramétrage de la production ». Le
         relevé ne devine pas cette adresse — selon la version elle s'ouvre par
         `component=` ou par `page=` — il reprend celle du jeu. Mais le DOM
         contient aussi ce que d'autres joueurs y écrivent (messages, pages
         d'alliance) : on ne garde pas l'adresse lue, on la reconstruit à partir
         de la seule chose qu'on en accepte, la forme du paramètre. */
      prodUrl: prodLink(),
      empire: lireEmpire(),
      lf,
      /* ISS-377 : population et nourriture, dans la barre de ressources de
         toute page de planète ; elles disent ce qui retient la population. */
      vie: (() => { const tip = id => document.getElementById(id)?.getAttribute('data-tooltip-title') || '';
        return vieDuJeu(tip('population_box'), tip('food_box')); })(),
      lfSeen: lfPage ? { [lfPage]: Date.now() } : null,
      lfComplet,
      /* Le menu du jeu dit, sur n'importe quelle page, si cet univers a des
         formes de vie. C'est un fait du compte, pas du poste : sans lui, un
         deuxième ordinateur devait rouvrir une page de forme de vie à la main
         avant que le relevé accepte d'y passer. On ne lit que la forme du
         paramètre dans les liens du menu, rien de ce qui est écrit dedans. */
      lfMenu: lfAuMenu(),
      /* Le décalage du serveur sur UTC, en secondes, relu à chaque page : le
         panneau en tire l'heure serveur de ses propres heures. Null quand
         l'horloge du jeu ne se lit pas — le panneau garde alors le dernier
         connu et le dit. */
      srvOff: (() => { try { return decalageServeur(); } catch (e) { return null; } })(),
      slots,
      slotsBoost,
      decouverte: component === 'galaxy' ? lireDecouverte() : null,
      /* ENH-611 : les bonus de forme de vie des vaisseaux et des expéditions,
         lus quand le joueur ouvre leur page récapitulative. */
      bonusFdv: /^lfbonuses$/i.test(component) ? lireBonusFdv() : null,
      /* La file du chantier, avec ses quantités (ISS-246) : le minuteur seul
         dit ce qui se construit, jamais combien. */
      fileChantier: lireFileChantier(),
      timers: unique,
      orion: lireOrion(component)
    };
  }

  /**
   * ENH-697 : ce que le jeu dit des missions Orion. Le menu, présent partout,
   * dit si une récompense attend ; le reste se lit quand le joueur ouvre le
   * scanner. Ce que l'onglet affiché ne montre pas reste absent de l'objet :
   * le relevé d'avant garde sa valeur.
   * @param {string} component la page ouverte
   * @returns {object|null} null quand la page n'a pas de menu Orion
   */
  function lireOrion(component) {
    const menu = document.querySelector(ORION.menu);
    if (!menu) return null;
    const o = { gain: menu.classList.contains(ORION.gain) };
    if (component !== 'orion') return o;
    const un = s => document.querySelector(s);
    const li = un(ORION.lithium), res = un(ORION.reservoir), sf = un(ORION.sansFlotte), lim = un(ORION.limite), pl = un(ORION.places), cs = un(ORION.coutScan);
    if (li && li.dataset.value != null) o.lithium = Math.floor(+li.dataset.value) || 0;
    if (res) o.reservoir = orionNombre(res.textContent);
    if (sf) o.sansFlotte = orionNombre(sf.textContent) || 0;
    const m = pl ? [0, pl.dataset.value, pl.dataset.capacity] : /(\d+)\s*\/\s*(\d+)/.exec(clean(lim?.textContent));
    if (m) o.places = [+m[1] || 0, +m[2] || 0];
    if (cs) o.coutScan = orionNombre(cs.getAttribute('data-tooltip-title') || cs.textContent);
    if (un(ORION.liste)) o.anomalies = [...document.querySelectorAll(ORION.fiche)].slice(0, 20).map(lireAnomalie).filter(Boolean);
    return o;
  }

  /**
   * Une fiche d'anomalie scannée. Les colonnes se lisent par leur rang :
   * niveau, objectif, durée, vagues, distance, type, coût de la récompense.
   * @param {Element} f
   * @returns {object|null} null si la fiche ne se laisse pas lire, ou si sa
   *   position est déjà prise par une autre anomalie
   */
  function lireAnomalie(f) {
    const c = [...f.querySelectorAll('.scannerResultRow:not(.header) > .cell')], b = f.querySelector('.discoverButton');
    const cible = (/\d+:\d+:\d+/.exec(clean(c[1]?.textContent)) || [])[0];
    if (c.length < 7 || !cible || (b && b.getAttribute('data-position-taken') === '1')) return null;
    const gains = [0, 0, 0];
    let autres = 0;
    f.querySelectorAll('.rewardLine').forEach(l => {
      const n = orionNombre(l.querySelector('.rewardAmount')?.textContent) || 0;
      const i = ['metal', 'crystal', 'deuterium'].findIndex(k => l.querySelector('resource-icon.' + k));
      if (i >= 0) gains[i] += n; else autres++;
    });
    return { nom: clean(f.querySelector('.scannerResultName')?.textContent).slice(0, 60), cible,
      niveau: orionNombre(c[0].textContent), minutes: orionMinutes(c[2].textContent), vagues: orionNombre(c[3].textContent),
      livraison: !!c[5].querySelector('.delivery'), pvp: !!f.querySelector('.scannerResultTitle .pvp'),
      cout: orionNombre(c[6].getAttribute('data-tooltip-title') || c[6].textContent), gains, autres };
  }

  /**
   * Les rapports d'espionnage affichés dans la messagerie, un par cible (la
   * plus récente lecture), au plus 100.
   * @returns {Array<{coords:string, lune:boolean, joueur:string, nom:string, at:number,
   *   def:number|null, flotte:number|null, defense:object|null, vaisseaux:object|null}>}
   */
  function lireEspionnages() {
    const out = new Map();
    // une valeur que le jeu a cachée faute de sondes reste inconnue, jamais 0
    const val = (el, cache, attr) => el.getAttribute(cache) === '1' ? null
      : /^\d+$/.test(el.getAttribute(attr) || '') ? +el.getAttribute(attr) : null;
    // un détail par unité : des nombres entiers sous des identifiants du jeu
    const unites = (el, cache, attr) => {
      if (el.getAttribute(cache) === '1') return null;
      let o = null; try { o = JSON.parse(el.getAttribute(attr) || 'null'); } catch (e) { o = null; }
      if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
      const r = {};
      for (const [k, v] of Object.entries(o)) if (/^\d+$/.test(k) && Number.isFinite(+v) && +v > 0) r[k] = Math.round(+v);
      return r;
    };
    for (const el of document.querySelectorAll('.rawMessageData[data-raw-hiddendef]')) {
      const coords = String(el.getAttribute('data-raw-coordinates') || '').trim();
      const at = +el.getAttribute('data-raw-timestamp') * 1000;
      if (!/^\d+:\d+:\d+$/.test(coords) || !Number.isFinite(at) || at <= 0) continue;
      const r = { coords, lune: el.getAttribute('data-raw-targetplanettype') === '3',
        joueur: String(el.getAttribute('data-raw-targetplayerid') || '').replace(/\D/g, '').slice(0, 12),
        nom: clean(el.getAttribute('data-raw-playername')).slice(0, 40), at,
        def: val(el, 'data-raw-hiddendef', 'data-raw-defensevalue'),
        flotte: val(el, 'data-raw-hiddenships', 'data-raw-fleetvalue'),
        defense: unites(el, 'data-raw-hiddendef', 'data-raw-defense'),
        vaisseaux: unites(el, 'data-raw-hiddenships', 'data-raw-fleet') };
      const cle = coords + (r.lune ? '|L' : '|P'), avant = out.get(cle);
      if (!avant || avant.at < at) out.set(cle, r);
    }
    return [...out.values()].sort((a, b) => b.at - a.at).slice(0, 100);
  }

  /**
   * L'encadré « Chantier spatial » de la page affichée, en heures absolues.
   * Le reste de l'unité en cours se lit dans le texte, que le jeu tient à
   * jour ; le reste de la file dans l'attribut, figé à la naissance de la page.
   * @returns {{lots:object[], uniteFin:number, fileFin:number|null}|{lots:[]}|null}
   *   null quand la page ne porte pas l'encadré ; `lots` vide quand il ne construit rien.
   */
  function lireFileChantier() {
    const box = document.querySelector(SEL_FILE_CHANTIER);
    if (!box) return null;
    const f = ogFileChantier(box.innerHTML || '');
    if (!f) return { lots: [] };
    const meta = document.querySelector('meta[name="ogame-timestamp"]');
    const naissance = meta && Number(meta.content) ? Number(meta.content) * 1000 : Date.now() - performance.now();
    const unite = f.unite != null ? f.unite : f.uniteIso;
    if (unite == null) return null;
    return {
      lots: f.lots,
      /* Arrondie à dix secondes : la page renvoie son relevé quand il change, et
         le texte du jeu et l'horloge du poste ne tournent pas à la même seconde. */
      uniteFin: Math.round((Date.now() + unite * 1000) / 1e4) * 1e4,
      fileFin: f.file != null ? naissance + f.file * 1000 : null
    };
  }

  /* La dernière lecture de la Galaxie, et les textes dont elle vient : une
     infobulle dit « dans 17h 37m », pas l'heure de fin. Recalculer à chaque
     passage décalerait la fin d'autant, et le relevé repartirait sans rien
     de neuf. Mêmes textes, même lecture. */
  let galaxieLue = { cle: '', val: null };
  /**
   * L'exploration du système affiché dans la Galaxie (ENH-394). Lecture seule.
   * @returns {{sys:string, libres:number[], retours:Object<string,number>}|null}
   *   null hors Galaxie, ou tant que le système n'est pas dessiné
   */
  function lireDecouverte() {
    const g = +(document.querySelector(GALAXIE.galaxie) || {}).value, sy = +(document.querySelector(GALAXIE.systeme) || {}).value;
    if (!(g > 0 && sy > 0)) return null;
    const lignes = [];
    for (let pos = 1; pos <= 15; pos++) {
      const r = document.querySelector(GALAXIE.rangee + pos);
      if (!r) continue;
      const a = r.querySelector(GALAXIE.attente);
      lignes.push({ pos, libre: !!r.querySelector(GALAXIE.libre), attente: a ? clean(a.getAttribute('data-tooltip-title') || a.getAttribute('title') || '') : null });
    }
    if (!lignes.length) return null;
    const cle = g + ':' + sy + JSON.stringify(lignes);
    if (galaxieLue.cle !== cle) {
      const d = decouverteDuJeu(lignes, Date.now());
      galaxieLue = { cle, val: d ? { sys: g + ':' + sy, ...d } : null };
    }
    return galaxieLue.val;
  }

  /**
   * Les bonus de forme de vie de la page « Tous les bonus forme de vie »
   * (ENH-611), relevée sur s284-fr le 2026-12-17. Chaque vaisseau a sa ligne
   * de titre (`h30`) que le jeu nomme par l'identifiant du vaisseau, avec six
   * cases : structure, bouclier, attaque, vitesse, fret, carburant. « - » veut
   * dire aucun bonus ; la case du carburant ajoute son plafond (« -30 % max. »)
   * après le chiffre, d'où la lecture du premier pourcentage seulement.
   * @returns {{vx:Object<string,{v:number,f:number,c:number}>, expo:number}|null}
   *   null tant que la page n'est pas dessinée
   */
  function lireBonusFdv() {
    const pct = t => { const m = /(-?\d+(?:[.,]\d+)?)\s*%/.exec(clean(t)); return m ? +m[1].replace(',', '.') : 0; };
    const vx = {};
    document.querySelectorAll('#lfbonusescomponent inner-bonus-item-heading[h30]').forEach(h => {
      const id = String(h.getAttribute('data-toggable') || '');
      if (!/^2\d\d$/.test(id)) return;
      const c = [...h.querySelectorAll('bonus-item')].map(x => pct(x.textContent));
      if (c.length >= 6) vx[id] = { v: c[3], f: c[4], c: c[5] };
    });
    const e = document.querySelector('#lfbonusescomponent inner-bonus-item-heading[data-toggable="ResultBooster"] .subCategoryBonus');
    if (!Object.keys(vx).length && !e) return null;
    return { vx, expo: e ? pct(e.textContent) : 0 };
  }

  /**
   * Cet univers offre-t-il les pages de forme de vie ? Lu dans le menu du jeu.
   * @returns {boolean|null} null quand la page n'a pas de menu : on ne sait pas
   */
  function lfAuMenu() {
    const menu = document.getElementById('menuTable');
    if (!menu) return null;
    return [...menu.querySelectorAll('a[href]')]
      .some(a => /[?&]component=lf[a-z]*(&|$)/i.test(a.getAttribute('href') || ''));
  }

  /**
   * Adresse du paramétrage de la production, reconstruite : même origine, même
   * chemin, et rien d'autre que `page`/`component` tels que le jeu les écrit.
   * @returns {string|null}
   */
  function prodLink() {
    const a = document.querySelector('a[href*="esourcesettings" i]');
    if (!a) return null;
    try {
      const ici = new URL(location.href), u = new URL(a.href, location.href);
      if (u.origin !== ici.origin || u.pathname !== ici.pathname) return null;
      const comp = u.searchParams.get('component'), page = u.searchParams.get('page');
      const v = new URL(ici.origin + ici.pathname);
      if (/^resourcesettings$/i.test(comp || '') && /^ingame$/i.test(page || '')) {
        v.searchParams.set('page', 'ingame'); v.searchParams.set('component', comp);
      } else if (!comp && /^resourcesettings$/i.test(page || '')) {
        v.searchParams.set('page', page);
      } else return null;
      return v.href;
    } catch (e) { return null; }
  }

  /* Le panneau publie ce qu'il recommande ; on le montre sur la tuile. On
     n'ajoute qu'une classe et une étiquette inerte : rien n'est cliqué, rien
     n'est envoyé, et l'étiquette ne peut pas intercepter un clic. */
  let prio = {}, asks = [], hints = {}, commande = {}, rates = {}, donors = {}, defLot = {}, cargo = null, convoi = null, lean = false, tour = {}, rq = 0, band = {}, noshop = false, large = false, peau = false, clair = false, colonne = [], teintes = {}, liseres = {}, panneau = 'relief', ordrePl = null, ferraille = null, ici = false, livs = {};
  /* Chaque règle vise un bloc nommé, repéré sur la page, et ne fait que le
     masquer. Elles ne s'appliquent que si le joueur a coché « Épurer », et
     décocher les retire toutes d'un coup. */
  /* Épurer, c'est quatre gestes, et aucun ne redessine quoi que ce soit : on
     enlève ce qui parasite la lecture et on laisse la page du jeu telle
     qu'elle est. C'est ce qui se répare tout seul quand Gameforge bouge
     quelque chose — on ne lit ici que quatre identifiants. */
  /* La barre Gameforge et la bannière ne sont plus d'ici : elles ont chacune
     leur interrupteur, « Masquer la bannière » et « Masquer la pub », que masque.js
     pose à document_start pour qu'elles ne clignotent pas. */
  const LEAN = `html.copilote-lean #siteHeader,
html.copilote-lean #siteFooter{display:none}
/* Le fond du jeu est une photo posée sur le corps de la page : elle se voit
   entre les panneaux et derrière le texte des listes. On garde l'aplat.
   La peau repose le sien par-dessus — même règle, plus bas dans la feuille. */
html.copilote-lean body{background-image:none !important;background-color:var(--cp-fond) !important}
/* Le menu grossit d'un septième. Un zoom, et non une taille de police : le
   jeu dessine ses entrées sur des images de fond à hauteur fixe, et le texte
   seul, grossi, débordait de son bouton. Sous la peau, c'est le rail qui
   prend le relais — inutile d'agrandir ce qui est hors de l'écran. */
/* Grossi, le menu déborde de son couloir : le jeu lui laisse 170 px entre
   le bord et la page, et un septième de plus en fait 199. On le décale
   d'autant vers la gauche, dans la marge de l'écran — sans quoi sa colonne
   d'icônes passait par-dessus les panneaux du jeu. Le décalage est écrit
   avant le zoom, qui le grossit lui aussi : 26 px deviennent 30.
   Cette marge n'existe qu'au-delà de 1056 px de fenêtre — la page du jeu en
   fait 996, centrées. En dessous, le menu garde sa taille : mieux vaut un
   menu normal qu'un menu rogné par le bord de l'écran. */
@media (min-width:1060px){
  html.copilote-lean:not(.copilote-peau) #links{margin-left:-26px;zoom:1.15}
}
.copilote-menu a, .copilote-menu a .textlabel, a.copilote-menu, a.copilote-menu .textlabel{color:var(--cm) !important}`;

  /* La largeur. Le jeu range sa page dans un cadre étroit et centré : sur un
     écran large, deux bandes mortes à gauche et à droite, et des cases à six
     par ligne alors que la place existe. Rien n'est déplacé ici — le cadre
     s'étale, et chaque colonne prend ce qu'il lui faut.
     La colonne du jeu ne s'étire pas : elle épouse son contenu, plafonnée à
     `--copilote-jeu`. Une page à cases y gagne — ses listes, libérées de
     leur largeur fixe, étalent leurs cases sur une ligne — tandis qu'une page
     à tableau, Galaxie, garde sa taille et laisse la liste des planètes se
     ranger juste à côté plutôt qu'au bout de l'écran.
     `!important` est partout obligatoire : le jeu fixe ces largeurs par
     identifiant, et aucune classe ne bat un identifiant. */
  const LARGE = `html.copilote-large{--copilote-jeu:1400px}
html.copilote-large .copilote-cadre{display:flex !important;flex-wrap:wrap;align-items:flex-start;
width:auto !important;max-width:none !important;margin-left:0 !important;margin-right:0 !important}
html.copilote-large .copilote-rang{flex:0 0 100%;min-width:0;position:relative}
html.copilote-large .copilote-col-menu,
html.copilote-large .copilote-col-planetes{flex:0 0 auto}
html.copilote-large .copilote-col-jeu{flex:0 1 auto;min-width:0;
width:auto !important;max-width:var(--copilote-jeu);
margin-left:0 !important;margin-right:0 !important}
html.copilote-large #middle .maincontent,
html.copilote-large #technologies,
html.copilote-large #technologies > ul,
html.copilote-large ul.icons{width:auto !important;max-width:none !important}`;

  /* ---------- les heures du jeu, dans la zone du joueur ----------

     Le jeu écrit ses heures dans celle de son serveur. À onze heures d'écart,
     chaque arrivée de flotte demande un calcul de tête, et c'est la nuit
     qu'on se trompe. On réécrit donc les heures que le jeu marque d'un
     instant : le chiffre vient de l'attribut, jamais du texte lu.

     Deux garde-fous. On ne remplace un texte que s'il dit exactement l'heure
     que le serveur donnerait à cet instant-là : sinon on passe, et rien ne
     bouge. Et l'heure du serveur reste à portée de souris, dans l'infobulle,
     parce qu'une alliance se donne rendez-vous dans celle-là.

     L'horloge du jeu n'est pas touchée : elle se réécrit chaque seconde et
     efface ce qu'on y pose — essayé, elle avale tout en trois secondes.
     C'est donc elle qui reste le repère en heure serveur. */

  const d2 = n => String(n).padStart(2, '0');

  /** Le décalage du serveur sur UTC, en secondes, ou null s'il ne se lit pas. */
  function decalageServeur() {
    /* L'instant de naissance de la page, que le jeu écrit en clair, et la
       même seconde telle que son horloge l'affiche : entre les deux, le
       décalage. On ne devine rien du pays du serveur. */
    const meta = document.querySelector('meta[name="ogame-timestamp"]');
    const epoch = meta && Number(meta.content);
    const horloge = document.querySelector('.OGameClock');
    const t = horloge && (horloge.textContent || '').match(/(\d{1,2}):(\d{2}):(\d{2})/);
    if (!t) return null;
    /* L'horloge tourne depuis la naissance de la page : comparée à l'instant
       de naissance seul, une page restée ouverte dix minutes donnait dix
       minutes de trop, et l'arrondi au quart basculait. On avance donc
       l'instant du temps écoulé depuis. Sans la balise, l'horloge du poste
       fait le repère — l'arrondi au quart absorbe un poste mal réglé de
       quelques minutes. */
    const maintenant = epoch ? epoch + performance.now() / 1000 : Date.now() / 1000;
    let d = (+t[1]) * 3600 + (+t[2]) * 60 + (+t[3]) - (Math.floor(maintenant) % 86400);
    if (d > 43200) d -= 86400; else if (d < -43200) d += 86400;
    /* L'horloge a pu avancer d'une seconde ou deux depuis que la page est
       née. Les fuseaux allant par quart d'heure, on arrondit au quart. */
    return Math.round(d / 900) * 900;
  }

  /** L'heure d'un instant telle que le serveur l'écrit. */
  function heureServeur(epoch, dec, avecSec) {
    const j = (epoch + dec) % 86400;
    return d2(Math.floor(j / 3600)) + ':' + d2(Math.floor(j % 3600 / 60))
      + (avecSec ? ':' + d2(j % 60) : '');
  }

  /** La même, à la montre du joueur. */
  function heureIci(epoch, avecSec) {
    const d = new Date(epoch * 1000);
    return d2(d.getHours()) + ':' + d2(d.getMinutes())
      + (avecSec ? ':' + d2(d.getSeconds()) : '');
  }

  /** La date complète que le jeu écrit en heure serveur : jour, mois, seconde. */
  const DATE_JEU = /^(\d{2})\.(\d{2})\.(\d{4}) (\d{2}):(\d{2}):(\d{2})$/;

  /** L'instant que désigne une date écrite à l'heure du serveur. */
  function epochDeDate(m, dec) {
    return Date.UTC(+m[3], m[2] - 1, +m[1], +m[4], +m[5], +m[6]) / 1000 - dec;
  }

  /** La même date, à la montre du joueur. */
  function dateIci(epoch) {
    const d = new Date(epoch * 1000);
    return d2(d.getDate()) + '.' + d2(d.getMonth() + 1) + '.' + d.getFullYear()
      + ' ' + d2(d.getHours()) + ':' + d2(d.getMinutes()) + ':' + d2(d.getSeconds());
  }

  /* Le mode choisi par l'interrupteur du panneau : 'server' (le défaut, comme
     le jeu) ou 'local'. Les heures du jeu le suivent comme celles du panneau. */
  let heuresMode = 'server';

  /* Une heure reconnue garde ses deux écritures sur elle — celle du serveur,
     celle du joueur — et `montreHeure` pose celle du mode, l'autre dans
     l'infobulle. Basculer revient donc à relire deux attributs : aucun calcul
     sur un texte qu'on aurait soi-même déjà réécrit. */
  function poseHeure(n, srv, ici) {
    n.dataset.cpSrv = srv;
    n.dataset.cpIci = ici;
    n.classList.add('copilote-heure');
    montreHeure(n);
  }
  /** Écrit l'heure du mode, et seulement si elle diffère : la page ne bouge pas pour rien. */
  function montreHeure(n) {
    const loc = heuresMode === 'local';
    const txt = loc ? n.dataset.cpIci : n.dataset.cpSrv;
    const titre = loc ? 'heure du serveur : ' + n.dataset.cpSrv : 'heure locale : ' + n.dataset.cpIci;
    if (n.textContent !== txt) n.textContent = txt;
    if (n.title !== titre) n.title = titre;
  }
  /** Vrai si le nœud porte encore l'une de nos deux écritures. */
  const dejaPosee = (n, txt) => n.classList.contains('copilote-heure') && n.dataset.cpSrv != null
    && (txt === n.dataset.cpSrv || txt === n.dataset.cpIci);

  /** Écrit dans le fuseau choisi ce que le jeu date d'un instant précis. */
  function heuresIci() {
    const dec = decalageServeur();
    if (dec == null) return;
    // Le joueur vit à l'heure du serveur : il n'y a rien à traduire.
    if (dec === -new Date().getTimezoneOffset() * 60) return;
    document.querySelectorAll('[data-arrival-time]').forEach(cadre => {
      const epoch = Number(cadre.getAttribute('data-arrival-time'));
      if (!epoch) return;
      for (const n of [cadre, ...cadre.querySelectorAll('*')]) {
        if (n.children.length) continue;
        const txt = (n.textContent || '').trim();
        if (dejaPosee(n, txt)) { montreHeure(n); continue; }
        /* Le texte doit dire l'heure du serveur pour cet instant-là, à la
           seconde ou à la minute. Tout le reste — une durée, un compte à
           rebours, un nombre de vaisseaux — ne ressemble pas et ne bouge pas. */
        const avecSec = txt.length > 5;
        if (txt !== heureServeur(epoch, dec, avecSec)) continue;
        poseHeure(n, txt, heureIci(epoch, avecSec));
      }
    });
    /* Les messages. Le jeu n'y date rien d'un attribut : la seule source est
       le texte, qu'on n'accepte donc que dans sa forme entière — jour, mois,
       année, heure à la seconde. Rien d'autre dans le jeu ne s'écrit ainsi,
       et une durée ou un compte à rebours ne peut pas lui ressembler.

       Deux exclusions. L'horloge, qui porte la même forme et reste le repère
       en heure serveur. Et ce qu'on a déjà traduit : sans cette marque, chaque
       passage décalerait la date un peu plus — une date à l'heure du joueur
       a la même forme qu'une date du serveur. */
    (function balaye(p) {
      for (const n of p.children) {
        if (n.classList.contains('OGameClock')) continue;
        if (n.children.length) { balaye(n); continue; }
        const txt = (n.textContent || '').trim();
        if (dejaPosee(n, txt)) { montreHeure(n); continue; }
        const m = DATE_JEU.exec(txt);
        if (!m) continue;
        poseHeure(n, m[0], dateIci(epochDeDate(m, dec)));
      }
    })(document.body);
  }

  /* Le menu du jeu. Trois gestes, et rien d'autre : une entrée de plus vers
     Mouvements de flotte, les entrées payantes masquées quand le joueur le
     demande, un peu de couleur sur les autres — le gris sur gris du jeu se
     lit mal, et la couleur dit du même coup de quelle famille est la page.

     On ne nomme aucune page à la main : le lien de chaque entrée porte déjà
     le nom de sa page, et le jaune des boutiques est celui que le jeu leur
     donne. Gameforge peut donc renommer sa boutique sans rien casser ici. */
  const MENU_COULEURS = {
    overview: '#cfe0ff', supplies: '#f0b37b', facilities: '#f0b37b',
    lfbuildings: '#9ad6a0', lfresearch: '#9ad6a0', lfbonuses: '#9ad6a0',
    research: '#c7a6ff', shipyard: '#8aa9ff', defenses: '#8aa9ff',
    fleetdispatch: '#7fe0d0', movement: '#7fe0d0', galaxy: '#7fe0d0',
    empire: '#e4edff', alliance: '#e4edff'
  };
  /** La page que vise un lien du menu, ou '' quand son URL n'en nomme pas. */
  const compDuLien = a => ((a.getAttribute('href') || '').match(/component=([a-z]+)/i) || ['', ''])[1].toLowerCase();
  /* Le menu se trouve par son identifiant, et par rien d'autre. Chercher
     ailleurs « une liste qui porte un lien Flotte » ramasserait, sur une page
     écrite par les joueurs, un lien écrit par eux. Si Gameforge renomme son
     `#menuTable`, le témoin le dit et on se tait : c'est le bon silence. */
  const leMenu = () => document.getElementById('menuTable');
  /** La case d'une entrée : son <li>, ou le lien lui-même si le menu n'en a pas. */
  const caseDuLien = a => a.closest('li') || a;
  /** Vrai dès qu'un morceau de l'entrée est peint en jaune par le jeu. */
  function entreeJaune(a) {
    return [a, ...a.querySelectorAll('*')].some(n => {
      const c = (getComputedStyle(n).color.match(/\d+/g) || []).map(Number);
      return c.length >= 3 && c[0] > 150 && c[1] > 120 && c[2] < 90;
    });
  }
  /* Le copilote n'ajoute plus rien au menu du jeu : il n'en recolore que les
     entrées et cache les payantes si le joueur l'a demandé. Si Gameforge
     renomme son `#menuTable`, tout se tait — le témoin le dit, plutôt que de
     laisser chercher. */
  let menuEtat = 'absent';
  /** Repose le menu : les payantes cachées, les autres colorées. */
  function peintMenu() {
    const menu = leMenu();
    if (!menu) { menuEtat = 'absent'; return; }
    let payantes = 0;
    menu.querySelectorAll('a[href]').forEach(a => {
      const li = caseDuLien(a);
      /* Le jaune se lit une fois : une entrée cachée n'a plus de couleur à
         montrer, et la nôtre ne doit pas être reprise pour celle du jeu. */
      if (!li.classList.contains('copilote-paye') && !li.classList.contains('copilote-menu')
          && entreeJaune(a)) {
        li.classList.add('copilote-paye');
      }
      if (li.classList.contains('copilote-paye')) {
        payantes++;
        li.style.display = noshop ? 'none' : '';
        return;
      }
      const c = MENU_COULEURS[compDuLien(a)];
      if (c) { li.classList.add('copilote-menu'); li.style.setProperty('--cm', c); }
    });
    menuEtat = 'ok:' + payantes + 'payantes';
  }

  /* Le cadre du jeu ne se nomme pas : un identifiant peut changer, et une page
     d'alliance porte du balisage écrit par d'autres joueurs. Il se déduit de
     deux morceaux que le jeu pose lui-même de part et d'autre de son contenu —
     le menu et la liste des planètes : leur plus proche ancêtre commun est le
     cadre, et les enfants directs qui les portent sont les colonnes. Faute de
     l'un des deux, ou d'une colonne sur trois, rien ne bouge : une mise en
     page à moitié posée serait pire que celle du jeu. */
  let largeEtat = 'éteint', leCadre = null;
  /** Marque le cadre du jeu et ses trois colonnes, ou laisse la page intacte. */
  function poseLargeur() {
    const comp = pageCourante();
    /* La peau amène la largeur avec elle : sa grille, dans la colonne étroite
       du jeu, retomberait à trois cases par ligne, et ses deux flancs n'ont
       de place nulle part ailleurs. Elle ne l'amène que sur les pages qu'elle
       habille — ailleurs, le réglage seul décide. */
    /* Deux listes d'autorisés, pas une interdiction : le réglage de largeur
       garde la sienne — les pages où le copilote conseille — et la peau
       apporte la sienne, plus large, qui va jusqu'à Empire et Alliance.
       Une page absente des deux ne reçoit rien. */
    const ici = (large && PAGES_COPILOTE.indexOf(comp) >= 0)
      || (peau && PAGES_CADRE.indexOf(comp) >= 0);
    /* Un seul interrupteur, sur la racine : l'ôter rend au jeu sa page, sans
       rien à défaire. */
    document.documentElement.classList.toggle('copilote-large', ici);
    if (!ici) { largeEtat = large ? 'hors page' : 'éteint'; leCadre = null; return; }
    const menu = leMenu(), milieu = document.getElementById('middle');
    if (!menu || !milieu) { largeEtat = menu ? 'sans contenu' : 'sans menu'; return; }
    /* Le cadre se déduit de deux morceaux qui ne bougent jamais : le menu et
       la colonne du contenu. La liste des planètes ferait un troisième repère
       naturel, mais la peau la déménage sous le menu — s'en servir ici, c'est
       perdre le cadre à la seconde où elle part. */
    const hauts = new Set();
    for (let x = menu; x && x !== document.body; x = x.parentNode) hauts.add(x);
    let cadre = null;
    for (let x = milieu; x && x !== document.body; x = x.parentNode) {
      if (hauts.has(x)) { cadre = x; break; }
    }
    if (!cadre) { largeEtat = 'sans cadre'; return; }
    const colonne = n => { let x = n; while (x && x.parentNode !== cadre) x = x.parentNode; return x; };
    /* Une colonne déjà marquée se retrouve à sa marque : celle des planètes
       n'a plus de planètes dedans une fois la liste déménagée. */
    const marquee = c => [...cadre.children].find(n => n.classList.contains(c));
    const planetes = document.getElementById('planetList');
    const gauche = colonne(menu), jeu = colonne(milieu);
    const droite = marquee('copilote-col-planetes') || (planetes && colonne(planetes));
    if (!droite) { largeEtat = 'sans planètes'; return; }
    if (!gauche || !droite || !jeu || gauche === droite || jeu === gauche || jeu === droite) {
      largeEtat = 'sans colonnes'; return;
    }
    cadre.classList.add('copilote-cadre');
    gauche.classList.add('copilote-col-menu');
    droite.classList.add('copilote-col-planetes');
    jeu.classList.add('copilote-col-jeu');
    /* Le cadre porte plus que ses trois colonnes : le jeu y range aussi sa
       barre de ressources et son en-tête, qui n'ont rien à faire dans un
       flanc. Tout ce qui n'est pas une colonne prend donc sa propre ligne —
       sans qu'on ait à savoir ce que c'est, ni combien il y en a. */
    for (const n of cadre.children) {
      if (n === gauche || n === droite || n === jeu) continue;
      // notre propre colonne est une colonne, pas une rangée
      if (n.classList.contains('cp-colonne')) continue;
      n.classList.add('copilote-rang');
    }
    leCadre = cadre;
    largeEtat = 'posé';
  }

  /* La peau : notre dessin de la page, à la place de celui du jeu. Un essai,
     sur une seule page — celle où le joueur passe ses journées.
     Rien n'est supprimé. Le contenu du jeu reste dans la page, poussé hors de
     l'écran, et chaque case que nous dessinons clique la sienne : le jeu
     accroche ses actions en jQuery et les envoie avec un jeton, que nous
     n'avons pas à connaître. Son panneau de détail n'est pas redessiné non
     plus, il est déplacé chez nous — il porte le bouton qui construit. Le
     refaire, ce serait réécrire le protocole du jeu, et le premier changement
     de jeton nous laisserait avec un bouton mort. Le jeu le pose en absolu,
     pour le faire flotter sur son illustration ; sous notre grille il revient
     dans le flux, et c'est tout ce qu'on lui change.
     Faute de cases, la peau se retire : la page du jeu reparaît entière. */
  /* Les pages à cases. Elles partagent le même balisage — des listes de cases
     coiffées d'un titre, chacune avec son niveau et son panneau de détail —
     donc un seul dessin les couvre toutes, Bâtiments des formes de vie
     compris.
     Deux pages du jeu ressemblent à celles-là sans en être : Recherche des
     formes de vie a des cases sans niveau et sans panneau de détail — nos
     cartes n'y diraient qu'un nom et un tiret, et le clic ne mènerait nulle
     part ; Bonus des formes de vie n'a pas de cases du tout. Flotte et
     Galaxie, elles, sont des formulaires : les refaire serait refaire le
     jeu. */
  const PAGES_PEAU = ['supplies', 'facilities', 'research', 'shipyard', 'defenses', 'lfbuildings'];
  /* Le cadre va plus loin que la grille : il ne sait rien du contenu, donc il
     vaut pour toute page que le copilote connaît. Flotte, Mouvement, Galaxie,
     Empire et Alliance gardent leur contenu — ce sont des formulaires et des
     tableaux, qui appartiennent au jeu — et prennent le rail, les planètes et
     la colonne. Rien n'est écrit dans leur contenu, pas même sur Alliance,
     où il vient d'autres joueurs. */
  const PAGES_CADRE = PAGES_PEAU.concat(
    ['overview', 'fleetdispatch', 'movement', 'galaxy', 'empire', 'alliance', 'combatsim']);
  const PEAU = `/* Les couleurs de la peau, en un seul endroit. Le sombre est celui du jeu ;
   le clair est celui du panneau, pour que les deux se ressemblent. Seules
   ces valeurs changent : pas une règle plus bas ne connaît une couleur. */
html{--cp-fond:#070b16;--cp-surface:#101a2b;--cp-surface2:#131c30;
--cp-creux:#0c1120;--cp-survol:#16203a;--cp-ligne:#28335a;
--cp-texte:#e4edff;--cp-doux:#9fb2d4;--cp-faible:#8e98b8;
--cp-accent:#8aa9ff;--cp-accent-vif:#c3d4ff;
--cp-bon:#4fdeb0;--cp-bon-fond:rgba(79,222,176,.14);
--cp-attention:#ffc95c;--cp-mauvais:#ff7a8a;
--cp-voile:rgba(12,17,32,.85);--cp-ombre:rgba(6,9,18,.72);
--cp-ombre-portee:rgba(0,0,0,.6);
/* L'encre posée sur l'accent : tout ce qui s'écrit dans une pastille pleine.
   Elle vit à part de --cp-texte, qui va sur le fond. */
--cp-encre:#0c1120}
html.copilote-peau.copilote-clair{--cp-fond:#eef1f8;--cp-surface:#ffffff;--cp-surface2:#f3f5fb;
--cp-creux:#e9edf7;--cp-survol:#e3e9f8;--cp-ligne:#d6dcec;
--cp-texte:#141a2c;--cp-doux:#4a5570;--cp-faible:#6b7389;
--cp-accent:#3d5fd6;--cp-accent-vif:#2746b5;
--cp-bon:#0f9a70;--cp-bon-fond:rgba(15,154,112,.12);
--cp-attention:#b07800;--cp-mauvais:#c8354a;
--cp-voile:rgba(255,255,255,.85);--cp-ombre:rgba(20,26,44,.45);
--cp-ombre-portee:rgba(20,26,44,.22);--cp-encre:#ffffff}

/* Les habillages du panneau, repris ici : la bande, les pastilles et la peau
   prennent les couleurs du panneau d'à côté, pour que ce soit visiblement le
   même copilote des deux côtés de l'écran. Relief est le défaut au-dessus.
   Ces blocs passent après le clair : une peau sombre reste sombre, comme dans
   le panneau, où seul Relief suit le thème du système. */
html[data-cp-skin=domaine]{--cp-accent:#8aa9ff;--cp-accent-vif:#c3d4ff}
/* « Une couleur par page » : dans le jeu, la page est celle du jeu. */
html[data-cp-skin=domaine][data-cp-page=supplies]{--cp-accent:#ffb155;--cp-accent-vif:#ffd0a0;--cp-encre:#2a1400}
html[data-cp-skin=domaine][data-cp-page=lfbuildings]{--cp-accent:#ffb155;--cp-accent-vif:#ffd0a0;--cp-encre:#2a1400}
html[data-cp-skin=domaine][data-cp-page=facilities]{--cp-accent:#c4a0ff;--cp-accent-vif:#ddc7ff;--cp-encre:#1b0f33}
html[data-cp-skin=domaine][data-cp-page=research]{--cp-accent:#5ec9ff;--cp-accent-vif:#a7e2ff;--cp-encre:#042030}
html[data-cp-skin=domaine][data-cp-page=lfresearch]{--cp-accent:#5ec9ff;--cp-accent-vif:#a7e2ff;--cp-encre:#042030}
html[data-cp-skin=domaine][data-cp-page=shipyard]{--cp-accent:#4fdeb0;--cp-accent-vif:#9df0d6;--cp-encre:#03251b}
html[data-cp-skin=domaine][data-cp-page=defenses]{--cp-accent:#ff8fb1;--cp-accent-vif:#ffc2d4;--cp-encre:#2e0a18}
html[data-cp-skin=domaine][data-cp-page=fleetdispatch]{--cp-accent:#ffe066;--cp-accent-vif:#fff0ad;--cp-encre:#2b2300}
html[data-cp-skin=domaine][data-cp-page=movement]{--cp-accent:#ffe066;--cp-accent-vif:#fff0ad;--cp-encre:#2b2300}

html[data-cp-skin=hud]{--cp-fond:#04070d;--cp-surface:#0a1420;--cp-surface2:#0f1d2a;
--cp-creux:#02140f;--cp-survol:#122a24;--cp-ligne:#1d5f56;
--cp-texte:#d7f5ee;--cp-doux:#6f9a93;--cp-faible:#5c837d;
--cp-accent:#39e6c3;--cp-accent-vif:#9ff6e3;--cp-encre:#02140f;
--cp-bon:#39e6c3;--cp-bon-fond:rgba(57,230,195,.14);
--cp-attention:#ffb23d;--cp-mauvais:#ff5f7a}
/* Les angles coupés et la lueur du panneau, sur les deux nœuds qui portent la
   bande. Le reste de la page du jeu n'est pas à nous : on ne l'entaille pas. */
html[data-cp-skin=hud] .copilote-bande,html[data-cp-skin=hud] .copilote-eta,html[data-cp-skin=hud] .copilote-tour{
border-radius:0;clip-path:polygon(0 0,calc(100% - 12px) 0,100% 12px,100% 100%,12px 100%,0 calc(100% - 12px));
box-shadow:0 0 18px color-mix(in srgb,var(--cp-accent) 10%,transparent)}
html[data-cp-skin=hud] .copilote-pin,html[data-cp-skin=hud] .copilote-tag,html[data-cp-skin=hud] .copilote-go{border-radius:0}
html[data-cp-skin=hud] .copilote-zone::before{font-family:ui-monospace,Menlo,monospace;letter-spacing:.18em}

html[data-cp-skin=arcade]{--cp-fond:#0c0719;--cp-surface:#1b1033;--cp-surface2:#241546;
--cp-creux:#120a24;--cp-survol:#2c1a52;--cp-ligne:#3a2563;
--cp-texte:#f3efff;--cp-doux:#a79cc9;--cp-faible:#8d82b0;
--cp-accent:#ff5fa2;--cp-accent-vif:#ffa6cb;--cp-encre:#2a0a1a;
--cp-bon:#5ef0b8;--cp-bon-fond:rgba(94,240,184,.14);
--cp-attention:#ffd166;--cp-mauvais:#ff6b8b;
/* Le second ton du dégradé, et l'encre qui se lit dessus : deux jetons de
   plus, parce qu'une pastille d'Arcade est un dégradé, pas un aplat. */
--cp-accent2:#8b5cf6;--cp-encre-vive:#ffffff}
html[data-cp-skin=arcade] .copilote-bande,html[data-cp-skin=arcade] .copilote-eta,html[data-cp-skin=arcade] .copilote-tour{
border-radius:14px}
html[data-cp-skin=arcade] .copilote-pin,html[data-cp-skin=arcade] .copilote-go{border-radius:9px}
html[data-cp-skin=arcade] .copilote-pin:not(.copilote-ici):not(.copilote-gris){
background:linear-gradient(135deg,var(--cp-accent),var(--cp-accent2));color:var(--cp-encre-vive) !important}
html.copilote-peau body{background-image:none !important;background-color:var(--cp-fond) !important}
html.copilote-peau .copilote-rail-hote > *:not(.cp-rail),
html.copilote-peau .copilote-col-menu > *:not(.copilote-chemin),
html.copilote-peau .copilote-col-planetes > *:not(.copilote-chemin){
position:absolute !important;left:-99999px !important;top:0 !important;width:160px !important}
/* Le flanc est un panneau, comme les cases de la barre du haut : un aplat,
   un liseré, et les modules dedans. Sa largeur a un plancher — la liste des
   planètes du jeu mesure 147 px et ne se rétrécit pas : vidée de sa largeur,
   elle se replie à zéro. On s'arrête donc juste au-dessus. */
/* La largeur du rail, c'est celle de son entrée la plus longue : aucune ne
   revient à la ligne, et pas un pixel n'est pris pour rien. Elle suit donc
   la langue du joueur — « Vue d'ensemble » ici, autre chose ailleurs.
   Deux bornes : la liste des planètes du jeu mesure 147 px et ne se rétrécit
   pas, et au-delà de 320 px un menu n'apprend plus rien de plus. */
html.copilote-peau .copilote-col-menu{width:max-content !important;
min-width:190px;max-width:320px}
/* Le jeu fait flotter ses blocs de menu : un flottant se rétracte sur son
   contenu, et le rail restait étroit dans une colonne large. */
html.copilote-peau .copilote-col-menu .copilote-chemin,
html.copilote-peau .copilote-col-menu #links{float:none !important;
width:100% !important;max-width:100% !important}
.cp-rail{display:flex;flex-direction:column;gap:0;box-sizing:border-box;
margin:0 6px;padding:8px 0 10px;background:var(--cp-surface);border:1px solid var(--cp-ligne);border-radius:8px}
.cp-rail .cp-lien{display:flex;align-items:center;gap:8px;padding:7px 12px;color:var(--cm,var(--cp-texte));
text-decoration:none;text-shadow:none;font:600 12px/1.35 Arial,sans-serif;letter-spacing:.03em;
white-space:nowrap;border-left:3px solid transparent;border-radius:0 4px 4px 0}
.cp-rail .cp-lien:hover{background:var(--cp-survol);color:var(--cp-texte)}
.cp-rail .cp-lien.cp-ici{background:var(--cp-survol);border-left-color:var(--cp-accent)}
/* la touche qui mène ici, dite sur le lien lui-même */
.cp-rail .cp-touche{margin-left:auto;text-decoration:none;
font:600 10px/1 ui-monospace,Menlo,monospace;color:var(--cp-faible);
border:1px solid var(--cp-ligne);border-radius:3px;padding:3px 5px}
.cp-rail .cp-lien:hover .cp-touche{color:var(--cp-texte);border-color:var(--cp-accent)}
.cp-rail .cp-fam{margin:13px 12px 4px;font:700 9px/1 Arial,sans-serif;letter-spacing:.12em;
text-transform:uppercase;color:var(--cp-faible)}
.cp-rail > .cp-fam:first-child{margin-top:2px}
/* le compte des planètes doublait le titre d'à côté et chevauchait le rail */
.cp-rail .cp-planetes #countColonies{display:none}
/* La barre du haut. Le jeu la pose en absolu, à des coordonnées calculées pour
   un cadre de mille pixels, et il écrit ses ressources en vignettes. Sous la
   peau elle redevient une ligne de texte : une étiquette, un chiffre.
   On ne touche pas à la boîte qui porte l'infobulle du jeu — c'est elle qu'on
   survole pour lire le détail d'une ressource, et elle reste la sienne. */
html.copilote-peau #top{display:flex;flex-wrap:wrap;align-items:center;gap:10px;
height:auto !important;top:0 !important;padding:0;box-sizing:border-box;
background-image:none !important}
/* Le jeu décale sa barre de 32 px pour laisser passer le bandeau du portail,
   et remonte la colonne du menu d'autant. Notre barre est plus haute que la
   sienne : les deux décalages se mordaient. On les remet à plat, et on ne
   garde la place du bandeau que s'il est encore là. */
html.copilote-peau:not(.cp-hide-bandeau) #top{padding-top:32px}
html.copilote-peau .copilote-col-menu{top:0 !important}
/* Remettre dans le flux ce que le jeu pose en absolu — et le suivre dans la
   bande : une pièce déménagée n'est plus enfant direct de la rangée, et la
   règle cessait de l'atteindre. Elle repartait alors à sa place d'origine,
   par-dessus le contenu de la page. */
html.copilote-peau #top > *,
html.copilote-peau .cp-barre > *{position:relative !important;left:auto !important;
top:auto !important;right:auto !important;flex:0 0 auto;background-image:none}
html.copilote-peau #top > #headerbarcomponent{order:-1;flex:0 0 100%;
width:auto !important;max-width:100% !important}
/* le logo et les officiers ne sont que des images : la barre n'en vit plus */
html.copilote-peau #top > #pageReloader,
html.copilote-peau #top > #commandercomponent{display:none !important}
/* Les deux porte-cases gardaient une hauteur et des marges taillées pour la
   barre d'origine : les ressources pendaient dix pixels plus bas que les
   messages. Remis à plat, tout se pose sur la même ligne. */
/* La bande disait ce que la colonne dit déjà, en mieux : une seule voix.
   La ligne des mouvements de flotte se tait pour la même raison — ce qu'elle
   annonce, la colonne le dit, et elle prenait une rangée pour « pas de
   mouvements ». */
html.copilote-peau .copilote-bande,
html.copilote-peau #notificationbarcomponent{display:none}
html.copilote-peau #resourcesbarcomponent,
html.copilote-peau #newmessagesindicatorcomponent{display:flex !important;align-items:center;
width:auto !important;height:auto !important;min-height:0 !important;
padding:0 !important;margin:0 !important}
html.copilote-peau #resources{width:auto !important;height:auto !important;
display:flex !important;gap:4px;align-items:stretch;padding:0 !important;margin:0 !important}
html.copilote-peau #resources .resource_tile{background-image:none !important;display:flex;
width:auto !important;height:auto !important;margin:0 !important;padding:0 !important}
/* l'image, et le lien de boutique qui la portait : la case de matière noire
   restait deux fois plus haute que ses voisines */
html.copilote-peau #resources .resourceIcon,
html.copilote-peau #resources a.overlay,
html.copilote-peau #resources img{display:none !important}
html.copilote-peau #resources .resource_tile > div{position:relative !important;
left:auto !important;top:auto !important;width:auto !important;height:auto !important;
display:flex !important;flex-direction:column;align-items:center;justify-content:center;gap:1px;
min-width:86px;min-height:44px;padding:3px 9px;text-align:center;
border:1px solid var(--cp-ligne);border-radius:5px;background:var(--cp-surface);cursor:help}
html.copilote-peau #resources .value{position:relative !important;display:block !important;
width:auto !important;height:auto !important;text-align:center !important}
html.copilote-peau #resources .value > span{position:relative !important;left:auto !important;
top:auto !important;width:auto !important;height:auto !important;display:block !important;
font:700 14px/1.25 Arial,sans-serif !important;color:var(--cp-texte) !important;
text-shadow:none !important;text-align:center !important}
/* Le jeu marque lui-même ce qui manque et ce qui déborde — énergie dans le
   rouge, soute presque pleine. En uniformisant la couleur des chiffres, on
   effaçait le seul signal qui se lit sans lire. On le lui rend. */
html.copilote-peau #resources .value > span.overmark{color:var(--cp-mauvais) !important}
html.copilote-peau #resources .value > span.middlemark{color:var(--cp-attention) !important}
html.copilote-peau #resources .resource_tile > div::before{display:block;
font:700 9px/1.3 Arial,sans-serif;letter-spacing:.1em;text-transform:uppercase;color:var(--cp-faible)}
html.copilote-peau #resources .resource_tile > div.metal::before{content:"métal"}
html.copilote-peau #resources .resource_tile > div.crystal::before{content:"cristal"}
html.copilote-peau #resources .resource_tile > div.deuterium::before{content:"deutérium"}
html.copilote-peau #resources .resource_tile > div.energy::before{content:"énergie"}
html.copilote-peau #resources .resource_tile > div.population::before{content:"population"}
html.copilote-peau #resources .resource_tile > div.food::before{content:"nourriture"}
html.copilote-peau #resources .resource_tile > div.darkmatter::before{content:"matière noire"}
html.copilote-peau #notificationbarcomponent{width:auto !important;min-width:0;
color:var(--cp-doux);font:400 12px/1.4 Arial,sans-serif;text-shadow:none}
html.copilote-peau #notificationbarcomponent *{background-image:none !important}
html.copilote-peau #newmessagesindicatorcomponent{gap:8px}
html.copilote-peau #newmessagesindicatorcomponent .messagesIndicator,
html.copilote-peau #newmessagesindicatorcomponent .chatIndicator{background-image:none !important;
width:auto !important;height:auto !important;padding:3px 9px;border:1px solid var(--cp-ligne);
border-radius:5px;background:var(--cp-surface);color:var(--cp-texte);font:700 13px/1.2 Arial,sans-serif;
text-indent:0 !important;overflow:visible !important;white-space:nowrap;min-width:0;min-height:44px;
display:inline-flex !important;align-items:center;justify-content:center;gap:5px;
position:relative !important}
/* le compte des messages était posé en absolu, au coin de la vignette qui
   n'existe plus : il revient à sa place, juste après le mot */
html.copilote-peau #newmessagesindicatorcomponent .newCount{position:relative !important;
left:auto !important;right:auto !important;top:auto !important;margin:0 !important;
display:inline-block !important}
/* Une enveloppe et une bulle : le compte dit le reste, et deux mots en
   capitales prenaient trois fois la place pour la même chose. */
html.copilote-peau #newmessagesindicatorcomponent .messagesIndicator::before{content:"✉";
font:400 15px/1 Arial,sans-serif;letter-spacing:0;text-transform:none;color:var(--cp-texte)}
html.copilote-peau #newmessagesindicatorcomponent .chatIndicator::before{content:"💬";
font:400 13px/1 Arial,sans-serif;letter-spacing:0;text-transform:none;color:var(--cp-texte)}
/* Les planètes, sur la ligne du haut : des pastilles de texte comme les
   ressources. L'image de chaque planète s'en va — dans une pastille d'une
   ligne, elle écrase le nom — et le lien du jeu reste le lien du jeu. */
/* Une seule barre, et les planètes dedans. Six encadrés côte à côte — chacun
   sa bordure, ses marges, son image — ne tenaient pas sur la ligne des
   ressources : ils passaient dessous. Un seul cadre, un filet entre les noms,
   pas d'image : la même information dans la moitié de la place.
   Le jeu nomme son conteneur d'image planetBarSpaceObjectContainer et non
   planetBarSpaceObject : on vise donc le début du nom, pas le nom entier. */
.cp-planetes-haut{display:flex !important;flex-wrap:nowrap;gap:0;overflow:hidden;
width:auto !important;height:auto !important;margin:0 0 0 auto !important;padding:0 !important;
border:1px solid var(--cp-ligne);border-radius:5px;background:var(--cp-surface)}
.cp-planetes-haut .smallplanet{flex:0 0 auto;display:flex;align-items:center;
width:auto !important;height:auto !important;margin:0 !important;padding:0 !important}
.cp-planetes-haut .smallplanet + .smallplanet{border-left:1px solid var(--cp-ligne)}
.cp-planetes-haut [class^="planetBarSpaceObject"],
.cp-planetes-haut img{display:none !important}
.cp-planetes-haut .planetlink{display:flex !important;align-items:baseline;gap:5px;
width:auto !important;height:auto !important;min-height:0 !important;
padding:5px 10px !important;line-height:1.3 !important;
border:0;border-radius:0;background:none;text-decoration:none;text-shadow:none}
.cp-planetes-haut .planetlink:hover{background:var(--cp-survol)}
.cp-planetes-haut .planetlink.active{background:var(--cp-survol);box-shadow:inset 0 -2px 0 var(--cp-accent)}
.cp-planetes-haut .planet-name{color:var(--cp-texte);font:700 12px/1.3 Arial,sans-serif}
/* Les coordonnées s'en vont : à six planètes, elles coûtent 370 px sur la
   ligne — de quoi faire passer toute la barre en dessous — pour une donnée que
   l'infobulle du jeu donne au survol. Le nom suffit à choisir. */
.cp-planetes-haut .planet-koords{display:none !important}
html.copilote-planetes-haut.copilote-peau .copilote-col-planetes{display:none !important}
/* Les pages qu'on n'habille pas — Galaxie, Alliance, Empire — gardent la
   largeur que le jeu leur donne. Sans rien d'autre, elles se collaient au
   rail et laissaient tout le vide à droite. Des marges automatiques posent
   leur cadre au milieu de la place qui reste, entre le rail et la colonne. */
html.copilote-peau:not(.copilote-peau-grille):not(.copilote-peau-flotte) .copilote-col-jeu{
margin-left:auto !important;margin-right:auto !important}
/* sous la peau, la colonne du jeu ne se plafonne plus : notre grille sait
   s'étaler, et la colonne de droite prend sa part du reste */
/* base zéro, et non auto : avec une base auto, la colonne du jeu réclame la
   largeur de sa grille et pousse celle du copilote à la ligne du dessous.
   À zéro, les quatre colonnes tiennent sur une ligne et le jeu prend ce qui
   reste. */
html.copilote-peau-grille .copilote-col-jeu{flex:1 1 0 !important;max-width:none !important}
/* La colonne n'est plus un bloc : une carte par sujet, posées l'une sous
   l'autre, chacune avec son titre. On lit la première et on agit. */
/* Elle garde ses 320 px tant qu'il y a la place, et passe sous le jeu quand
   l'écran est trop étroit — plutôt que de pousser le rail hors de l'écran. */
.cp-colonne{flex:1 1 320px;max-width:360px;min-width:0;margin:0 6px;padding:0;box-sizing:border-box;
display:flex;flex-direction:column;gap:10px;
font:400 13px/1.5 Arial,sans-serif;color:var(--cp-texte);text-shadow:none}
.cp-colonne .cp-carte{background:var(--cp-surface);border:1px solid var(--cp-ligne);border-radius:8px;
padding:10px 12px}
.cp-colonne h3{margin:0 0 8px;font:700 12px/1 Arial,sans-serif;letter-spacing:.1em;
text-transform:uppercase;color:var(--cp-doux)}
.cp-colonne .cp-act{display:block;padding:7px 0;border-top:1px solid var(--cp-ligne);
color:var(--cp-accent);text-decoration:none;font:700 12px/1.35 Arial,sans-serif}
/* Deux lignes au plus pour dire quoi : au-delà, c'est une explication, et
   l'explication est dans l'infobulle. */
.cp-colonne .cp-quoi{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;
overflow:hidden}
.cp-colonne .cp-act:hover{color:var(--cp-accent-vif)}
.cp-colonne .cp-act.copilote-gris{color:var(--cp-doux);font-weight:400}
.cp-colonne .cp-act small{display:block;color:var(--cp-doux);font-weight:400;font-size:11px}
/* Les six teintes du panneau, recopiées ici : les deux documents n'ont pas
   de feuille commune, et une planète doit garder sa couleur en passant de
   l'un à l'autre. Huit teintes (ENH-339), sans cyan, vert ni gris : ces
   teintes-là disent les ressources. Elles tournent au-delà de huit planètes. */
html.copilote-peau,.copilote-lisere{--p0:#8c9eff;--p1:#ffa94d;--p2:#c4a0ff;--p3:#ff6b6b;--p4:#ffe066;--p5:#f783c8;--p6:#ff8fb1;--p7:#e8c07a}
/* Sur fond clair, les mêmes teintes seraient illisibles : on prend celles du
   panneau en thème clair, qui disent les mêmes planètes en plus sombre. */
html.copilote-peau.copilote-clair,html.copilote-peau.copilote-clair .copilote-lisere{--p0:#3d4fc4;--p1:#b35c00;--p2:#6b3fc9;--p3:#c62828;--p4:#8a6a00;--p5:#a8237a;--p6:#c0336a;--p7:#8a5a1a}
/* Le liseré de la planète ouverte (ENH-213) : un repère, pas une commande.
   Il encadre toute la fenêtre (ENH-217) : un seul bord se perdait dans la
   marge du jeu. Fixe pour rester vu en défilant, vide au centre et
   transparent aux clics pour ne jamais prendre celui qui visait le jeu. Une
   lune garde la teinte de sa planète, en pointillés : même position, autre corps. */
.copilote-lisere{position:fixed;inset:0;border:4px solid var(--pc);box-sizing:border-box;
z-index:2147483646;pointer-events:none;background:transparent}
.copilote-lisere.copilote-lisere-lune{border-style:dashed}
.cp-colonne .cp-act .cp-ou{color:var(--pc,var(--cp-doux));font-weight:700}
html.copilote-peau-grille #middle .maincontent > *:not(.copilote-peau-panneau):not(.copilote-livraisons){
position:absolute !important;left:-99999px !important;top:0 !important;width:900px !important}
.copilote-peau-panneau{font:400 13px/1.5 Arial,sans-serif;color:var(--cp-texte);text-shadow:none;
display:flex;flex-direction:column;gap:14px;padding:4px 0 24px 10px}
/* Une seule ligne : le titre, ce que dit le jeu, ce que dit le plan, et le
   retour à la page du jeu. Ce qui ne tient pas se coupe plutôt que de
   prendre une rangée de plus — c'est un résumé, pas une lecture. */
.copilote-peau-panneau .cp-tete{display:flex;align-items:baseline;gap:12px;flex-wrap:nowrap;
overflow:hidden;padding-bottom:10px;border-bottom:1px solid var(--cp-ligne)}
.copilote-peau-panneau .cp-tete h2,
.copilote-peau-panneau .cp-tete .cp-rendre{flex:0 0 auto}
.copilote-peau-panneau h2{margin:0;font:700 17px/1.2 Arial,sans-serif;letter-spacing:.06em;
text-transform:uppercase;color:var(--cp-texte)}
.copilote-peau-panneau .cp-rendre{background:none;border:1px solid var(--cp-ligne);
color:var(--cp-doux);border-radius:4px;padding:3px 9px;font:400 11px/1.4 Arial,sans-serif;cursor:pointer}
.copilote-peau-panneau .cp-rendre:hover{color:var(--cp-texte);border-color:var(--cp-accent)}
/* La page Flotte, habillée et non redessinée : ses cases deviennent des
   cartes, son champ de saisie reste le sien, à sa place dans le formulaire. */
html.copilote-peau .cp-chemin-large{width:auto !important;max-width:none !important}
html.copilote-peau #technologies.cp-chemin-large{display:flex;gap:14px;align-items:flex-start}
html.copilote-peau #technologies.cp-chemin-large > .cp-chemin-large{flex:1 1 0;min-width:0}
html.copilote-peau-flotte .copilote-col-jeu{flex:1 1 0 !important}
/* L'illustration du jeu fait 250 px de haut pour un titre : on garde le
   titre, on laisse l'image. Les trois lignes d'état — flottes, retrait,
   mission — se rangent côte à côte au lieu de prendre trois rangées. */
html.copilote-peau-flotte .planet-header{background-image:none !important;
height:auto !important;min-height:0 !important;width:auto !important;
padding:0 !important;margin:0 0 8px !important}
/* Le jeu décale son titre de 144 px pour le poser sur l'illustration ; sans
   elle, il flottait à droite de tout le reste. */
html.copilote-peau-flotte .planet-header h2{margin:0 !important;padding:0 !important;
text-indent:0 !important;width:auto !important;text-align:left;
font:700 15px/1.3 Arial,sans-serif;color:var(--cp-texte);text-shadow:none}
html.copilote-peau-flotte .planet-header .toggleHeader{display:none}
html.copilote-peau-flotte .fleetStatus{display:inline-block;vertical-align:top;
width:auto !important;height:auto !important;background-image:none !important;
margin:0 6px 6px 0;padding:5px 10px;border:1px solid var(--cp-ligne);border-radius:6px;
background:var(--cp-surface);font:400 12px/1.5 Arial,sans-serif;color:var(--cp-doux);text-shadow:none}
html.copilote-peau .cp-flotte{display:grid !important;gap:8px;
grid-template-columns:repeat(auto-fill,minmax(190px,1fr));
width:auto !important;height:auto !important;padding:0 !important;margin:0 !important}
html.copilote-peau .cp-flotte > li.technology{display:grid !important;
grid-template-columns:80px minmax(0,1fr);grid-template-rows:auto auto auto;gap:2px 10px;
width:auto !important;height:auto !important;margin:0 !important;padding:8px 10px !important;
border:1px solid var(--cp-ligne);border-radius:6px;background:var(--cp-surface);text-align:left}
/* le nom, que le jeu ne montrait que dans son infobulle */
html.copilote-peau .cp-flotte > li.technology::before{content:attr(aria-label);
grid-column:2;grid-row:1;align-self:end;font:400 10px/1.25 Arial,sans-serif;
letter-spacing:.05em;text-transform:uppercase;color:var(--cp-doux)}
html.copilote-peau .cp-flotte .icon{grid-column:1;grid-row:1/4;align-self:center;position:relative}
/* le nombre disponible, en pastille sur l'image */
html.copilote-peau .cp-flotte .amount{position:absolute !important;left:3px !important;
top:3px !important;right:auto !important;bottom:auto !important;
width:auto !important;height:auto !important;padding:1px 6px;border-radius:4px;
background:var(--cp-voile);text-align:left !important}
html.copilote-peau .cp-flotte .amount .stockAmount{display:inline !important;
color:var(--cp-texte) !important;font:700 12px/1.4 Arial,sans-serif !important}
html.copilote-peau .cp-flotte > li.technology > input{grid-column:2;grid-row:3;
position:static !important;width:100% !important;height:auto !important;
left:auto !important;top:auto !important;box-sizing:border-box;padding:4px 7px;
border:1px solid var(--cp-ligne);border-radius:4px;background:var(--cp-creux);color:var(--cp-texte);
font:700 13px/1.2 Arial,sans-serif;text-align:left}
/* Le bouton qui ouvre le panneau, et la fenêtre qui le porte. */
.cp-bouton{margin-left:12px;padding:5px 12px;border:1px solid var(--cp-ligne);border-radius:5px;
background:var(--cp-surface);color:var(--cp-texte);font:700 11px/1.4 Arial,sans-serif;letter-spacing:.08em;
text-transform:uppercase;text-shadow:none;cursor:pointer}
.cp-bouton:hover{border-color:var(--cp-accent);color:var(--cp-texte)}
.cp-fenetre{position:fixed;inset:0;z-index:9000;background:var(--cp-ombre);
display:flex;align-items:center;justify-content:center;padding:24px}
.cp-fenetre-boite{position:relative;width:min(900px,100%);height:min(900px,100%);
background:var(--cp-creux);border:1px solid var(--cp-ligne);border-radius:10px;overflow:hidden;
box-shadow:0 30px 80px var(--cp-ombre-portee)}
.cp-fenetre iframe{width:100%;height:100%;border:0;display:block}
.cp-fermer{position:absolute;top:8px;right:10px;z-index:2;padding:4px 10px;
border:1px solid var(--cp-ligne);border-radius:5px;background:var(--cp-surface);color:var(--cp-doux);
font:700 11px/1.4 Arial,sans-serif;cursor:pointer}
.cp-fermer:hover{color:var(--cp-texte);border-color:var(--cp-accent)}
/* La bande du haut : un seul cadre, un seul fond, et les pièces dedans.
   Les cadres intérieurs s'effacent — c'est ce qui faisait des carreaux. */
.cp-barre{flex:0 0 100%;display:flex;flex-wrap:wrap;align-items:center;gap:0;
box-sizing:border-box;padding:0 6px;
border:0;border-bottom:1px solid var(--cp-ligne);border-radius:0;background:var(--cp-surface)}
/* La bande traverse l'écran d'un bord à l'autre : un seul trait, le sien, au
   bas duquel pendent les deux flancs — leur liseré du haut remonte d'un pixel
   pour ne faire qu'une ligne avec lui.
   La largeur est écrite avec l'identifiant du haut parce que la règle qui
   remet dans le flux ce que le jeu pose en absolu l'est aussi : sans lui son
   flex:0 0 auto l'emportait, la bande se repliait sur son contenu, et il
   restait un vide à droite entre elle et le bord de l'écran. */
html.copilote-peau #top > .cp-barre{flex:0 0 100%;margin:0}
/* Le mou de la ligne tombe là : entre les messages et la première planète.
   Les planètes et le bouton du copilote restent ainsi collés au bord droit,
   quelle que soit la largeur de l'écran. */
html.copilote-peau .cp-barre .cp-planetes-haut{margin-left:auto}
html.copilote-peau .cp-rail{margin-top:-1px;border-top-left-radius:0;border-top-right-radius:0}
html.copilote-peau .cp-colonne > .cp-carte:first-child{margin-top:-1px;
border-top-left-radius:0;border-top-right-radius:0}
html.copilote-peau .cp-barre #resources .resource_tile > div,
html.copilote-peau .cp-barre .messagesIndicator,
html.copilote-peau .cp-barre .chatIndicator,
html.copilote-peau .cp-barre .cp-bouton,
html.copilote-peau .cp-barre .cp-planetes-haut,
html.copilote-peau .cp-barre .cp-planetes-haut .smallplanet + .smallplanet{
border:0 !important;background:none !important;border-radius:0}
html.copilote-peau .cp-barre .cp-planetes-haut{overflow:visible}
/* le titre que le jeu donne à chaque groupe de cases */
.copilote-peau-panneau .cp-groupe{margin:0 0 -6px;font:700 11px/1 Arial,sans-serif;
letter-spacing:.1em;text-transform:uppercase;color:var(--cp-faible)}
.copilote-peau-panneau .cp-grille{display:grid;gap:8px;
grid-template-columns:repeat(auto-fill,minmax(176px,1fr))}
.copilote-peau-panneau .cp-case{position:relative;border:1px solid var(--cp-ligne);border-radius:6px;
background:var(--cp-surface);overflow:hidden}
.copilote-peau-panneau .cp-ouvrir{display:flex;align-items:center;gap:10px;width:100%;
text-align:left;padding:8px 10px;border:0;background:none;color:var(--cp-texte);
font:400 13px/1.4 Arial,sans-serif;cursor:pointer}
.copilote-peau-panneau .cp-case:hover{border-color:var(--cp-accent);background:var(--cp-survol)}
/* Une case en chantier : le temps qui reste, en bas de la carte, lisible
   sans chercher. */
.copilote-peau-panneau .cp-case[data-actif]{border-color:var(--cp-bon)}
.copilote-peau-panneau .cp-case[data-actif] .cp-ouvrir{padding-bottom:24px}
.copilote-peau-panneau .cp-encours{position:absolute;left:0;right:0;bottom:0;
padding:3px 10px;background:var(--cp-bon-fond);color:var(--cp-bon);
font:700 11px/1.4 Arial,sans-serif;text-align:center}
.copilote-peau-panneau .cp-ouvrir[aria-pressed="true"]{background:var(--cp-survol);
box-shadow:inset 3px 0 0 var(--cp-accent)}
/* l'image du jeu fait 100 px : on la réduit, on ne la redimensionne pas —
   sa place sur la planche de sprites ne se met pas à l'échelle */
.copilote-peau-panneau .cp-img{flex:0 0 46px;width:46px;height:46px;overflow:hidden;
border-radius:4px;display:block}
.copilote-peau-panneau .cp-img .icon{transform:scale(.46);transform-origin:top left;display:block}
.copilote-peau-panneau .cp-txt{display:flex;flex-direction:column;gap:1px;min-width:0}
.copilote-peau-panneau .cp-nom{color:var(--cp-doux);font-size:11px;letter-spacing:.04em;text-transform:uppercase}
.copilote-peau-panneau .cp-niv{font:700 20px/1.1 Arial,sans-serif}
.copilote-peau-panneau .cp-cible{position:absolute;top:6px;right:6px;border:0;border-radius:3px;
background:var(--cp-accent);color:var(--cp-creux);font:700 11px/1.5 Arial,sans-serif;padding:1px 7px;cursor:pointer}
.copilote-peau-panneau .cp-cible:hover{background:var(--cp-accent-vif)}
/* ta priorité n'a pas la teinte de la cible du plan ; pas encore confirmée,
   elle reste en creux jusqu'à ce que le panneau l'ait reprise */
.copilote-peau-panneau .cp-cible-prio,
.copilote-peau-panneau .cp-cible-prio:hover{background:var(--cp-attention)}
.copilote-peau-panneau .cp-cible-attente,
.copilote-peau-panneau .cp-cible-attente:hover{background:transparent;color:var(--cp-attention);
box-shadow:inset 0 0 0 1px var(--cp-attention)}
/* ce qui se compte ne se lance pas d'un clic : la pastille informe, sans
   faire croire qu'elle agit */
.copilote-peau-panneau .cp-cible-muette,
.copilote-peau-panneau .cp-cible-muette:hover{background:transparent;color:var(--cp-doux);
box-shadow:inset 0 0 0 1px var(--cp-ligne);cursor:default}
/* la pastille est posée sur la carte : le nom lui laisse la place, et
   seulement sur les cartes qui en portent une */
.copilote-peau-panneau .cp-case:has(.cp-cible) .cp-txt{padding-right:38px}
.copilote-peau-panneau .cp-cible[disabled]{background:var(--cp-ligne);color:var(--cp-doux)}
/* ce que le clic a donné, dit sur la pastille elle-même */
.copilote-peau-panneau .cp-cible[data-etat]::after{content:" · " attr(data-etat)}
.copilote-peau-panneau .cp-cible[data-etat="lancé"]{background:var(--cp-bon);color:var(--cp-creux)}
.copilote-peau-panneau .cp-cible[data-etat="pas payable"]{background:var(--cp-attention);color:var(--cp-creux)}
.copilote-peau-panneau .cp-vide{color:var(--cp-doux);font-size:12px}
/* Le jeu donne 654 px à son panneau et l'empile en trois étages posés en
   absolu : l'enveloppe, le contenu, le panneau. Les trois reviennent dans le
   flux. Mais tout ce qu'il y range est ancré à droite — le titre, le niveau,
   le bouton de montée — et son cadre est une image taillée pour 654 px.
   Étirée sur deux mille pixels, elle se répète en bandes et le titre part à
   un mètre de l'illustration. On sépare donc les deux rôles : la bande prend
   toute la largeur et sépare ce qu'on clique de ce qu'on lit, la carte garde
   ses proportions au milieu. --copilote-detail règle sa largeur, et 100% la
   rend à l'écran entier. */
.copilote-peau-panneau{--copilote-detail:1000px}
.copilote-peau-panneau .cp-detail{position:relative;min-height:1px;margin-top:6px;
padding:8px 0;border:1px solid var(--cp-ligne);border-radius:8px;background:var(--cp-surface2)}
.copilote-peau-panneau .cp-detail > #technologydetails_wrapper{position:relative !important;
left:auto !important;top:auto !important;width:auto !important;
max-width:var(--copilote-detail) !important;margin-left:auto;margin-right:auto}
.copilote-peau-panneau .cp-detail #technologydetails_content{position:relative !important;
width:auto !important;max-width:var(--copilote-detail) !important;
margin-left:auto;margin-right:auto;background-image:none !important;
background-color:transparent !important}
.copilote-peau-panneau .cp-detail #technologydetails{position:relative !important;
width:auto !important;max-width:none !important;background-image:none !important}`;

  /* Le menu du jeu, redessiné : ses liens, ses couleurs, notre trait. Les
     adresses sortent du menu lui-même — aucun nom de page n'est écrit ici, et
     le jour où Gameforge en ajoute une, elle est dans le rail sans qu'on y
     touche. Le jeu double chaque entrée : une icône muette, puis le libellé.
     On ne garde que ce qui porte un nom. */
  let leRail = null, leRailHote = null, leChemin = [];
  // la liste des planètes, et la place du jeu où la remettre
  let laListe = null, listeParent = null, listeSuivant = null;
  // le panneau de détail du jeu, et la place d'où on l'a pris
  let leDetail = null, detailParent = null, detailSuivant = null;

  /* Un flanc ne montre que ce pour quoi il est là : le rail à gauche, les
     planètes à droite. On marque, dans la colonne, l'enfant qui mène à ce
     qu'on garde ; ses voisins partent hors de l'écran — l'encart de mission,
     la bannière. Rien n'est nommé : on part de ce qu'on garde et on remonte,
     donc ce que le jeu ajoutera à côté s'en ira tout seul.
     Un seul étage, celui de la colonne : plus bas, on cacherait des morceaux
     du jeu qu'on ne connaît pas. */
  function enfantDeColonne(noeud, colonne) {
    for (let x = noeud; x && x !== document.body; x = x.parentNode) {
      const p = x.parentNode;
      if (p && p.classList && p.classList.contains(colonne)) return x;
    }
    return null;
  }

  function gardeDansColonne(garde, colonne) {
    const x = enfantDeColonne(garde, colonne);
    if (x) {
      x.classList.add('copilote-chemin');
      leChemin.push(x);
    }
    /* Colonne introuvable : on ne cache rien. Mieux vaut un encart de trop
       qu'un flanc vidé par erreur. */
  }

  function oteChemin() {
    for (const x of leChemin) x.classList.remove('copilote-chemin');
    leChemin = [];
  }

  function oteRail() {
    oteChemin();
    /* La liste des planètes appartient au jeu : on la remet où on l'a prise,
       sinon la page du jeu rendue se retrouve sans ses planètes. */
    if (laListe && listeParent) {
      laListe.classList.remove('cp-planetes-haut');
      listeParent.insertBefore(laListe, listeSuivant);
    }
    laListe = listeParent = listeSuivant = null;
    document.documentElement.classList.remove('copilote-planetes-haut');
    if (leRail) leRail.remove();
    if (leRailHote) leRailHote.classList.remove('copilote-rail-hote');
    leRail = leRailHote = null;
  }

  /* Le rail, rangé par familles. Le jeu liste ses pages à plat ; le joueur,
     lui, pense par gestes — construire, chercher, armer, voler. Une famille
     n'est qu'une liste de pages : celle que Gameforge ajoutera demain n'est
     dans aucune, et tombe à la fin sous « autres ». Rien ne se perd. */
  const RAIL_FAMILLES = [
    ['', ['overview']],
    ['construire', ['supplies', 'facilities', 'lfbuildings']],
    ['chercher', ['research', 'lfresearch', 'lfbonuses']],
    ['armer', ['shipyard', 'defenses']],
    ['voler', ['fleetdispatch', 'movement', 'galaxy']],
    ['empire', ['empire', 'alliance']]
  ];

  /* Une touche par page. Les lettres sont à nous — le jeu ne nomme pas ses
     pages en une lettre — mais les adresses viennent du menu : on n'invente
     aucune URL, et une page absente du menu n'a pas de touche. */
  const RAIL_TOUCHES = {
    overview: 'O', supplies: 'R', facilities: 'I', lfbuildings: 'V',
    research: 'C', lfresearch: 'B', shipyard: 'S', defenses: 'D',
    fleetdispatch: 'F', movement: 'M', galaxy: 'G', empire: 'E', alliance: 'A'
  };
  let touchesPosees = false;

  /* L'écouteur se pose une fois pour la vie du script : le rail, lui, se
     repose à chaque dessin, et un écouteur par rail s'empilerait. Rien ne
     part pendant qu'on écrit, ni avec une touche de commande — le jeu a ses
     propres raccourcis, et le chat des champs de saisie. */
  function poseTouches() {
    if (touchesPosees) return;
    touchesPosees = true;
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && laFenetre) { fermeFenetre(); return; }
      if (!leRail || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      // une touche de page n'emmène nulle part tant que la fenêtre est ouverte
      if (laFenetre) return;
      const t = e.target;
      if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || '') || t.isContentEditable)) return;
      const k = String(e.key || '').toUpperCase();
      const lien = [...leRail.querySelectorAll('a[data-touche]')].find(a => a.dataset.touche === k);
      if (!lien) return;
      e.preventDefault();
      location.href = lien.href;
    });
  }

  /** La rangée du haut : le seul enfant du cadre qui n'est pas une colonne. */
  function laRangee() {
    return leCadre && [...leCadre.children].find(x => x.classList.contains('copilote-rang'));
  }

  function poseRail(menu) {
    const hote = menu && menu.parentNode;
    if (!hote) return;
    const ici = pageCourante();
    const entrees = [];
    for (const a of menu.querySelectorAll('a[href]')) {
      // les entrées payantes suivent le réglage du menu : cachées là, cachées ici
      if (noshop && caseDuLien(a).classList.contains('copilote-paye')) continue;
      const lab = a.querySelector('.textlabel');
      const txt = clean(lab ? lab.textContent : '');
      // une entrée sans nom est une icône : le jeu double chaque ligne
      if (!txt) continue;
      entrees.push({ txt, href: a.getAttribute('href'), comp: compDuLien(a) });
    }
    /* Tout ou rien : un rail vide à la place du menu du jeu, et le joueur n'a
       plus de quoi quitter la page. */
    if (!entrees.length) return;
    const rail = document.createElement('nav');
    rail.className = 'cp-rail';
    const reste = entrees.slice();
    const famille = (titre, liste) => {
      if (!liste.length) return;
      if (titre) {
        const t = rail.appendChild(document.createElement('div'));
        t.className = 'cp-fam';
        t.textContent = titre;
      }
      for (const e of liste) {
        const n = rail.appendChild(document.createElement('a'));
        n.href = e.href;
        n.textContent = e.txt;
        n.className = 'cp-lien' + (e.comp && e.comp === ici ? ' cp-ici' : '');
        const c = MENU_COULEURS[e.comp];
        if (c) n.style.setProperty('--cm', c);
        const touche = RAIL_TOUCHES[e.comp];
        if (touche) {
          n.dataset.touche = touche;
          const u = n.appendChild(document.createElement('u'));
          u.className = 'cp-touche';
          u.textContent = touche;
        }
      }
    };
    for (const [titre, pages] of RAIL_FAMILLES) {
      const prises = [];
      for (const p of pages) {
        const i = reste.findIndex(e => e.comp === p);
        if (i >= 0) prises.push(reste.splice(i, 1)[0]);
      }
      famille(titre, prises);
    }
    famille('autres', reste);
    /* Les planètes passent sous le menu. Elles étaient à l'autre bout de
       l'écran, alors que le joueur fait sans cesse l'aller-retour entre une
       page et une planète : les deux moitiés du même geste se touchent enfin.
       On déplace la liste du jeu, on ne la recopie pas — elle garde ses
       infobulles et son code — et on retient d'où elle vient, pour l'y
       remettre quand la peau se retire. */
    /* Les planètes montent sur la ligne du haut. Dans un flanc, six lignes
       dans une colonne étroite obligeaient à défiler pour en atteindre une ;
       en haut, elles tiennent sur une ligne et chacune est à un clic.
       On déménage la liste du jeu : ses liens, ses infobulles et ses lunes
       viennent avec elle. */
    const haut = laRangee();
    const pl = document.getElementById('planetList');
    if (haut && pl && pl.parentNode) {
      laListe = pl;
      listeParent = pl.parentNode;
      listeSuivant = pl.nextSibling;
      pl.classList.add('cp-planetes-haut');
      haut.appendChild(pl);
      document.documentElement.classList.add('copilote-planetes-haut');
    }
    poseTouches();
    hote.classList.add('copilote-rail-hote');
    hote.insertBefore(rail, hote.children[0] || null);
    leRail = rail;
    leRailHote = hote;
  }

  /* Monter une case. On n'écrit pas la requête du jeu : on ouvre sa case, on
     attend son panneau, et on clique son bouton. Deux précautions, et elles
     comptent toutes les deux : le panneau doit être celui de la bonne case —
     le jeu le refait à chaque ouverture, et cliquer dans celui d'avant
     monterait autre chose — et le bouton doit être `upgrade`, celui qui paie
     en ressources. À côté de lui vivent celui qui paie en matière noire et
     celui qui démolit.
     Pas de bouton `upgrade` : le jeu dit non, il manque de quoi payer. On le
     dit sur la pastille et on s'arrête là. */
  function souris(el) {
    for (const t of ['mousedown', 'mouseup', 'click']) {
      el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window }));
    }
  }

  function construire(id, cible, pastille) {
    /* On relit la case au moment du clic. Le jeu refait sa liste de cases sans
       arrêt, et celle qu'on tenait à la peinture peut ne plus être dans la
       page : on cliquait alors dans le vide. */
    const li = document.querySelector('li.technology[data-technology="' + id + '"]');
    if (!li) { pastille.dataset.etat = 'case introuvable'; return; }
    const e = li.querySelector('.level[data-value]') || li.querySelector('.amount[data-value]');
    const niv = e ? +e.dataset.value || 0 : null;
    /* Le bouton du jeu monte d'un niveau, quel qu'il soit — il ne sait pas où
       le plan veut aller. Si la case a déjà atteint ce qu'on demande, cliquer
       la ferait monter plus haut que prévu. On s'arrête. */
    if (niv != null && cible != null && niv >= cible) { pastille.dataset.etat = 'déjà fait'; return; }
    pastille.disabled = true;
    pastille.dataset.etat = 'ouvre';
    souris(li.querySelector('.icon') || li);
    let reste = 12;
    const tente = () => {
      const det = document.getElementById('technologydetails');
      if (det && String(det.dataset.technologyId) === String(id)) {
        const b = det.querySelector('button.upgrade');
        if (b) { souris(b); pastille.dataset.etat = 'lancé'; return; }
        pastille.dataset.etat = 'pas payable';
        pastille.disabled = false;
        return;
      }
      if (--reste > 0) setTimeout(tente, 150);
      else { pastille.dataset.etat = 'sans panneau'; pastille.disabled = false; }
    };
    setTimeout(tente, 150);
  }

  /* Ce que le panneau latéral sait, posé à droite de la page : le joueur n'a
     plus d'onglet à ouvrir pour savoir quoi faire. La colonne vit dans le
     cadre, à côté de celle des planètes, et prend sa part de la largeur. */
  let laColonne = null;

  /* Une carte par sujet, plutôt qu'une liste d'affilée : ce qui se fait sur
     cette page d'abord, le reste de la journée ensuite. Le joueur lit la
     première carte et agit sans avoir à trier. Une carte sans ligne ne se pose
     pas — une section vide n'apprend rien. */
  /** Un caractère qui a un sens dans une expression, rendu inoffensif. */
  const echappe = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  /* Une action nomme souvent ses planètes dans sa phrase. On y peint les noms
     qu'on connaît, de leur teinte, et rien d'autre : le texte reste celui du
     panneau, découpé, jamais réécrit.
     Les noms les plus longs passent devant, sinon « Caribou » mangerait
     « Caribou Land ». */
  function ecrisEnCouleur(hote, texte) {
    const noms = Object.keys(teintes).filter(Boolean).sort((a, b) => b.length - a.length);
    const morceau = (t, cls, pc) => {
      if (!t) return;
      const s = hote.appendChild(document.createElement('span'));
      if (cls) s.className = cls;
      s.textContent = t;
      if (pc != null) s.style.setProperty('--pc', 'var(--p' + pc + ')');
    };
    if (!noms.length) { morceau(texte, '', null); return; }
    const re = new RegExp('(' + noms.map(echappe).join('|') + ')', 'g');
    let i = 0;
    for (const m of String(texte).matchAll(re)) {
      morceau(texte.slice(i, m.index), '', null);
      morceau(m[0], 'cp-ou', teintes[m[0]]);
      i = m.index + m[0].length;
    }
    morceau(texte.slice(i), '', null);
  }

  function carteColonne(c, titre, lignes) {
    if (!lignes.length) return;
    const carte = c.appendChild(document.createElement('section'));
    carte.className = 'cp-carte';
    const h = carte.appendChild(document.createElement('h3'));
    h.textContent = titre;
    for (const l of lignes) {
      const a = carte.appendChild(document.createElement(l.url ? 'a' : 'div'));
      a.className = 'cp-act' + (l.gris ? ' copilote-gris' : '');
      if (l.url) a.href = l.url;
      /* Trois choses se lisent d'un coup d'œil : quoi, où, quand. Le
         pourquoi — deux phrases, parfois trois — passe à l'infobulle : il se
         lit quand on hésite, pas à chaque passage. Dans une colonne de trois
         cents pixels, l'afficher noyait les actions sous les explications. */
      const q = a.appendChild(document.createElement('span'));
      q.className = 'cp-quoi';
      ecrisEnCouleur(q, l.what);
      const s = a.appendChild(document.createElement('small'));
      /* La planète porte sa couleur, la même que sa pastille dans le panneau :
         d'un flanc à l'autre, une planète se reconnaît sans se lire. */
      if (l.ou) {
        const o = s.appendChild(document.createElement('span'));
        o.className = 'cp-ou';
        o.textContent = l.ou;
        const pc = l.pc != null ? l.pc : teintes[l.ou];
        if (pc != null) o.style.setProperty('--pc', 'var(--p' + pc + ')');
      }
      if (l.quand) {
        const q2 = s.appendChild(document.createElement('span'));
        q2.textContent = (l.ou ? ' · ' : '') + l.quand;
      }
      a.title = [l.what, l.ou, l.quand, l.why].filter(Boolean).join(' · ');
    }
  }

  function poseColonne(cadre, ici) {
    if (laColonne) { laColonne.remove(); laColonne = null; }
    const dIci = (ici || []).map(l => ({ what: l.what, ou: l.ou, quand: l.quand, why: l.why, url: l.url, gris: l.gris }));
    if (!cadre || (!colonne.length && !dIci.length)) return;
    const c = document.createElement('aside');
    c.className = 'cp-colonne';
    carteColonne(c, 'à faire ici', dIci);
    carteColonne(c, "aujourd'hui", colonne);
    if (!c.children.length) return;
    cadre.appendChild(c);
    laColonne = c;
  }

  let peauEtat = 'éteinte', laPeau = null, peauRevelee = false, laCle = '';
  /* Les comptes à rebours des cases en chantier. La peau ne se redessine que
     lorsque le plan change ; un compte à rebours, lui, change à chaque
     seconde. On garde donc la main sur ces étiquettes-là pour les réécrire
     en place, sans rien reposer. */
  let lesMinuteurs = [];

  /** Un temps restant, dit court : « 18 s », « 9 min », « 2 h 05 ». */
  const compte = sec => sec >= 3600
    ? Math.floor(sec / 3600) + ' h ' + String(Math.floor(sec % 3600 / 60)).padStart(2, '0')
    : sec >= 60 ? Math.ceil(sec / 60) + ' min' : Math.max(0, Math.ceil(sec)) + ' s';

  function majMinuteurs() {
    const maintenant = Date.now();
    for (const m of lesMinuteurs) {
      if (!m.el.parentNode) continue;
      /* La fin vient du jeu, en secondes : on ne compte pas le temps nous-
         mêmes, on lit la sienne. */
      const t = m.li.querySelector('[data-end]');
      const fin = t ? +t.dataset.end * 1000 : 0;
      m.el.textContent = (m.vise ? '→ ' + m.vise + ' · ' : '')
        + (fin ? compte((fin - maintenant) / 1000) : 'en cours');
    }
  }


  /** Dessine la page à notre façon, ou rend celle du jeu. */
  function peintPeau() {
    const comp = pageCourante();
    /* Deux portées : le cadre, qui ne touche pas au contenu, et la grille,
       qui le remplace. Une page sans case prend le cadre seul. */
    const cadre = peau && !peauRevelee && PAGES_CADRE.indexOf(comp) >= 0;
    const veutGrille = cadre && PAGES_PEAU.indexOf(comp) >= 0;
    const rendre = (etat) => {
      document.documentElement.classList.remove('copilote-peau');
      /* Le panneau de détail appartient au jeu : on le remet avant de jeter
         le nôtre, qui l'héberge. */
      if (leDetail && detailParent) detailParent.insertBefore(leDetail, detailSuivant);
      leDetail = detailParent = detailSuivant = null;
      if (laPeau) { laPeau.remove(); laPeau = null; }
      if (laColonne) { laColonne.remove(); laColonne = null; }
      /* La bande rend ses pièces d'abord : elle les a prises à la rangée du
         haut, et le rail rendra ensuite les planètes au flanc du jeu. Dans
         l'autre sens, la liste finissait là où la bande l'avait trouvée. */
      oteBarre();
      oteRail();
      oteFlotte();
      oteBouton();
      document.documentElement.classList.remove('copilote-peau-grille');
      document.documentElement.classList.remove('copilote-clair');
      laCle = '';
      peauEtat = etat;
    };
    if (!cadre) { rendre(peauRevelee ? 'rendue' : peau ? 'hors page' : 'éteinte'); return; }
    const hote = document.querySelector('#middle .maincontent');
    const tuiles = veutGrille ? [...document.querySelectorAll('li.technology[data-technology]')] : [];
    /* Une page à cases sans case n'est pas la page qu'on croit : elle garde
       son contenu et s'en tient au cadre, plutôt que de recevoir un panneau
       vide par-dessus. */
    const grille = veutGrille && !!hote && tuiles.length > 0;
    document.documentElement.classList.add('copilote-peau');
    /* Le jour ou la nuit : une classe, et toutes les couleurs suivent. */
    document.documentElement.classList.toggle('copilote-clair', clair);
    /* Le contenu du jeu ne part hors de l'écran que là où on le remplace. */
    document.documentElement.classList.toggle('copilote-peau-grille', grille);
    const dit = marques(meta('planet-id'));
    const want = {};
    for (const id of Object.keys(dit)) want[id] = dit[id].lvl;
    const aFaire = aCommander(meta('planet-id'));
    const cases = tuiles.map(li => {
      const c = lireTuile(li, want);
      c.src = (dit[c.id] || {}).src;
      if (c.compte && c.cible == null) c.commande = aFaire[c.id];
      return c;
    });
    const lignes = ((band || {}).pages || {})[comp] || [];
    // Tant que rien ne change, on ne repose rien : la page clignoterait.
    const cle = JSON.stringify([comp, grille, cases.map(c => [c.id, c.niv, c.cible, c.src, c.actif, c.commande]),
      lignes.map(l => [l.what, l.quand, l.gris]), colonne.map(l => [l.what, l.quand])]);
    if (laCle === cle && (!grille || (laPeau && laPeau.parentNode === hote))) {
      peauEtat = grille ? 'posée' : 'cadre';
      return;
    }
    majMinuteurs();
    laCle = cle;
    /* Sans grille, le cadre se pose seul et le contenu du jeu reste entier. */
    if (!grille) {
      if (laPeau) { laPeau.remove(); laPeau = null; }
      poseCadre(lignes);
      peauEtat = 'cadre';
      return;
    }
    const p = document.createElement('div');
    p.className = 'copilote-peau-panneau';
    p.dataset.cle = cle;
    const tete = p.appendChild(document.createElement('div'));
    tete.className = 'cp-tete';
    const h = tete.appendChild(document.createElement('h2'));
    /* Le titre vient du jeu : il nomme sa page dans la langue du joueur, et y
       met la planète. Faute de titre, l'entrée du menu qui mène ici fait
       l'affaire — elle non plus n'est pas écrite par nous. Une page dont on
       ne sait pas le nom n'en reçoit aucun : on n'en invente pas. */
    /* L'en-tête du jeu porte son titre dans un h2, et parfois un lien à côté
       (« Paramétrage de la production ») : on prend le titre, pas la ligne. */
    const tete0 = hote.querySelector('header');
    const entete = tete0 && (tete0.querySelector('h2, h3') || tete0);
    const barre = leMenu();
    const entree = barre && [...barre.querySelectorAll('a[href]')]
      .find(a => compDuLien(a) === comp && clean((a.querySelector('.textlabel') || {}).textContent));
    const lab = entree && entree.querySelector('.textlabel');
    h.textContent = clean(entete ? entete.textContent : '')
      || clean(lab ? lab.textContent : '');
    /* Ce qu'il y a à faire ici a quitté cette ligne pour la colonne de
       droite, où chaque action a la place de dire son pourquoi. */
    const rendreBtn = tete.appendChild(document.createElement('button'));
    rendreBtn.className = 'cp-rendre';
    rendreBtn.type = 'button';
    rendreBtn.textContent = 'page du jeu';
    rendreBtn.addEventListener('click', () => { peauRevelee = true; peintPeau(); });
    /* Le jeu range ses cases en groupes et les coiffe d'un titre : quatre sur
       Recherche, deux au Chantier, un sur Ressources. Les aplatir en une seule
       grille ferait perdre ce que le jeu dit de ses propres cases. On suit donc
       ses listes, et on reprend leur titre quand elles en ont un. */
    const groupes = [];
    for (const c of cases) {
      const liste = c.li.parentNode;
      let g = groupes.find(x => x.liste === liste);
      if (!g) {
        const h = liste && liste.parentNode && liste.parentNode.querySelector('h2, h3');
        groupes.push(g = { liste, titre: clean(h ? h.textContent : ''), cases: [] });
      }
      g.cases.push(c);
    }
    lesMinuteurs = [];
    for (const g of groupes) {
      // un seul groupe sans titre : le titre de la page suffit, on n'en remet pas
      if (g.titre && groupes.length > 1) {
        const t = p.appendChild(document.createElement('h3'));
        t.className = 'cp-groupe';
        t.textContent = g.titre;
      }
      const grille = p.appendChild(document.createElement('div'));
      grille.className = 'cp-grille';
      for (const c of g.cases) {
      const carte = grille.appendChild(document.createElement('div'));
      carte.className = 'cp-case';
      /* Le clic droit retrouve sa tuile par ce numéro : la carte est posée hors
         des listes du jeu, `closest('li.technology')` ne l'atteindrait jamais. */
      carte.dataset.technology = String(c.id);
      const b = carte.appendChild(document.createElement('button'));
      b.className = 'cp-ouvrir';
      b.type = 'button';
      b.setAttribute('aria-pressed', 'false');
      /* L'image est celle du jeu, reprise telle quelle : la redessiner
         demanderait un dessin par case, et le jeu en a déjà un. Elle vient
         avec ses classes, donc avec sa place sur la planche de sprites ; on
         ne la redimensionne pas, on la réduit. */
      const img = c.li.querySelector('.icon');
      if (img) {
        const cadre = b.appendChild(document.createElement('span'));
        cadre.className = 'cp-img';
        cadre.appendChild(img.cloneNode(true));
      }
      const txt = b.appendChild(document.createElement('span'));
      txt.className = 'cp-txt';
      const n = txt.appendChild(document.createElement('span'));
      n.className = 'cp-nom';
      n.textContent = c.nom;
      const v = txt.appendChild(document.createElement('span'));
      v.className = c.niv == null ? 'cp-vide' : 'cp-niv';
      v.textContent = c.niv == null ? '—' : String(c.niv);
      // atteint ou dépassé, le plan n'a plus rien à demander ici
      if (c.commande) {
        const t = carte.appendChild(document.createElement('span'));
        t.className = 'cp-cible cp-cible-muette';
        t.textContent = '+' + c.commande;
        t.title = MARQUE_COMMANDE(c.commande);
      } else if (c.cible != null && (c.niv == null || c.niv < c.cible)) {
        /* Ce qui se compte ne se monte pas d'un clic : un vaisseau se commande
           par quantité, dans le formulaire du jeu, et son bouton de montée
           n'existe pas. La pastille dit alors ce que le plan veut, sans
           prétendre le lancer. */
        const t = carte.appendChild(document.createElement(c.compte ? 'span' : 'button'));
        t.className = 'cp-cible' + (c.compte ? ' cp-cible-muette' : '')
          + (c.src === 'prio' || c.src === 'attente' ? ' cp-cible-' + c.src : '');
        t.textContent = '→ ' + c.cible;
        if (!c.compte) {
          t.type = 'button';
          t.title = c.src && c.src !== 'plan' ? MARQUE[c.src].titre(c.cible) : 'Monter au niveau ' + c.cible;
          t.addEventListener('click', () => construire(c.id, c.cible, t));
        } else {
          t.title = 'Le plan en veut ' + c.cible + ' : ouvre la case pour en commander';
        }
      }
      /* Une case en chantier le dit sur elle-même : le jeu n'écrit son
         compte à rebours qu'en tout petit, sur l'image. */
      if (c.actif) {
        carte.dataset.actif = '1';
        const e = carte.appendChild(document.createElement('span'));
        e.className = 'cp-encours';
        lesMinuteurs.push({ el: e, li: c.li, vise: c.vise });
      }
      /* Le clic du jeu part sur l'icône, pas sur la case : c'est là qu'il
         écoute. Et il lui faut les trois temps d'une vraie souris. */
      b.addEventListener('click', () => {
        for (const x of grille.children) {
          const o = x.children[0];
          if (o && o.setAttribute) o.setAttribute('aria-pressed', 'false');
        }
        b.setAttribute('aria-pressed', 'true');
        souris(c.li.querySelector('.icon') || c.li);
      });
      }
    }
    const detail = p.appendChild(document.createElement('div'));
    detail.className = 'cp-detail';
    /* Le panneau de détail du jeu vient vivre ici, tel quel : déplacé, il
       garde son code et ses écouteurs, et le jeu continue d'écrire dedans.
       On retient d'où il vient : il appartient au jeu, et la page rendue
       doit le retrouver. */
    const vrai = document.getElementById('technologydetails_wrapper');
    if (vrai) {
      if (!detailParent && vrai.parentNode) {
        detailParent = vrai.parentNode;
        detailSuivant = vrai.nextSibling;
      }
      leDetail = vrai;
      detail.appendChild(vrai);
    }
    /* L'ancien panneau ne s'en va qu'une fois celui du jeu mis à l'abri dans
       le neuf. Le retirer d'abord l'emportait avec lui : la page perdait pour
       de bon de quoi ouvrir une case, et plus rien ne s'affichait. */
    if (laPeau) laPeau.remove();
    hote.insertBefore(p, hote.children[0] || null);
    laPeau = p;
    majMinuteurs();
    poseCadre(lignes);
    peauEtat = 'posée';
  }

  /* La page Flotte n'est pas une grille à nous. Son formulaire appartient au
     jeu : chaque case y porte le champ qui dit combien de vaisseaux partent, et
     refaire ce champ, ce serait refaire l'envoi. On ne la redessine donc pas,
     on l'habille — les cases deviennent des cartes, comme ailleurs, et pas un
     champ ne change de place dans le formulaire.
     Les listes se reconnaissent à ce qu'elles portent, non à leur nom : des
     cases du jeu qui tiennent chacune un champ de saisie. */
  let lesFlottes = [];

  function oteFlotte() {
    for (const n of lesFlottes) {
      n.classList.remove('cp-flotte');
      n.classList.remove('cp-chemin-large');
    }
    lesFlottes = [];
    document.documentElement.classList.remove('copilote-peau-flotte');
  }

  function poseFlotte() {
    oteFlotte();
    const champs = [...document.querySelectorAll('li.technology[data-technology] > input')];
    if (!champs.length) return;
    const mc = document.querySelector('#middle .maincontent');
    const listes = new Set();
    for (const i of champs) {
      const ul = i.parentNode && i.parentNode.parentNode;
      if (ul) listes.add(ul);
    }
    for (const ul of listes) {
      ul.classList.add('cp-flotte');
      lesFlottes.push(ul);
      /* Le jeu enferme ses listes dans des boîtes de quatre cents pixels :
         on élargit le chemin qui y mène, et rien d'autre. */
      for (let x = ul; x && x !== mc && x !== document.body; x = x.parentNode) {
        x.classList.add('cp-chemin-large');
        lesFlottes.push(x);
      }
    }
    document.documentElement.classList.add('copilote-peau-flotte');
  }

  /* Le panneau latéral porte déjà tout : Empire, Outils, Réglages, et le plan
     complet. Le refaire dans la page serait l'écrire deux fois et le laisser
     diverger. On l'ouvre donc tel quel, dans une fenêtre posée sur le jeu —
     c'est la même page d'extension, le même code, les mêmes réglages, et ce
     qu'on y change arrive dans la page par le chemin habituel.
     Le bouton vit dans la rangée du haut, repérée par sa marque et non par son
     nom : c'est la seule bande qui traverse la page. */
  let leBouton = null, laFenetre = null;

  function fermeFenetre() {
    if (laFenetre) laFenetre.remove();
    laFenetre = null;
  }

  function ouvreFenetre() {
    if (laFenetre) { fermeFenetre(); return; }
    let url = '';
    try { url = chrome.runtime.getURL('sidepanel.html'); } catch (e) {}
    if (!url) return;
    const f = document.createElement('div');
    f.className = 'cp-fenetre';
    const boite = f.appendChild(document.createElement('div'));
    boite.className = 'cp-fenetre-boite';
    const fermer = boite.appendChild(document.createElement('button'));
    fermer.className = 'cp-fermer';
    fermer.type = 'button';
    fermer.textContent = 'fermer';
    fermer.addEventListener('click', fermeFenetre);
    const cadre = boite.appendChild(document.createElement('iframe'));
    cadre.src = url;
    // un clic à côté referme : la fenêtre ne retient pas le joueur
    f.addEventListener('click', e => { if (e.target === f) fermeFenetre(); });
    document.body.appendChild(f);
    laFenetre = f;
  }

  function oteBouton() {
    if (leBouton) leBouton.remove();
    leBouton = null;
    fermeFenetre();
  }

  function poseBouton() {
    if (leBouton && leBouton.parentNode) return;
    /* La rangée du haut, celle que la mise en page large a marquée. Sans elle,
       pas de bouton : on ne va pas le poser au hasard dans la page du jeu. */
    const haut = laRangee();
    if (!haut) return;
    const b = document.createElement('button');
    b.className = 'cp-bouton';
    b.type = 'button';
    b.textContent = 'copilote';
    b.title = 'Le panneau du copilote : plan, empire, outils, réglages';
    b.addEventListener('click', ouvreFenetre);
    haut.appendChild(b);
    leBouton = b;
  }

  /* Une seule bande en haut, et tout dedans : les ressources, les messages, le
     bouton, les planètes. Chaque morceau avait son cadre et ses marges, ce qui
     faisait six boîtes sur deux lignes au lieu d'une barre. On les range donc
     dans une enveloppe à nous, et les cadres intérieurs disparaissent.
     La ligne du portail garde la sienne, au-dessus : elle est à Gameforge. */
  let laBarre = null, piecesBarre = [];

  function oteBarre() {
    for (const p of piecesBarre) if (p.parent) p.parent.insertBefore(p.noeud, p.suivant);
    piecesBarre = [];
    if (laBarre) laBarre.remove();
    laBarre = null;
  }

  function poseBarre() {
    const haut = laRangee();
    if (!haut) return;
    if (laBarre && laBarre.parentNode === haut) return;
    oteBarre();
    const b = document.createElement('div');
    b.className = 'cp-barre';
    /* Ce qui monte dans la bande : ce qui porte les ressources, ce qui porte
       les messages, les planètes, et notre bouton. Rien d'autre — et surtout
       pas ce que le jeu ajouterait plus tard sans qu'on sache quoi. */
    const pieces = [
      enfantDeColonne(document.getElementById('resources'), 'copilote-rang'),
      document.getElementById('newmessagesindicatorcomponent'),
      laListe,
      leBouton
    ];
    for (const n of pieces) {
      if (!n || !n.parentNode) continue;
      piecesBarre.push({ noeud: n, parent: n.parentNode, suivant: n.nextSibling });
      b.appendChild(n);
    }
    if (!b.children.length) { piecesBarre = []; return; }
    haut.appendChild(b);
    laBarre = b;
  }

  /* Le rail, les planètes et la colonne : ce qui ne dépend pas du contenu de
     la page, et qu'on pose donc partout de la même façon. */
  function poseCadre(lignes) {
    oteRail();
    poseRail(leMenu());
    if (leRail) gardeDansColonne(leRail, 'copilote-col-menu');
    /* La liste partie dans le rail, son flanc n'a plus rien à montrer. Tant
       qu'elle n'est pas partie, il garde ses planètes et perd le reste. */
    gardeDansColonne(document.getElementById('planetList'), 'copilote-col-planetes');
    poseColonne(leCadre, lignes);
    poseFlotte();
    poseBouton();
    poseBarre();
  }

  /* Stock affiché par le jeu, hors du snapshot : la surcouche en a besoin
     à chaque passage, pas seulement quand on envoie une photo. */
  const rawRes = id => {
    const e = document.getElementById('resources_' + id);
    return e && e.dataset.raw != null ? +e.dataset.raw : null;
  };

  const RES_NOMS = ['métal', 'cristal', 'deutérium'];
  const qte = n => Math.ceil(n).toLocaleString('fr-FR');
  /* Sur une pastille, le chiffre exact ne sert à rien : on ne décide pas d'un
     voyage à mille unités près. Le jeu écrit déjà ses coûts « 1M / 500K », on
     écrit comme lui. */
  const court = n => n >= 1e6 ? (n / 1e6).toFixed(1).replace('.0', '') + 'M'
    : n >= 1000 ? Math.round(n / 1000) + 'K' : String(Math.ceil(n));
  /* Et l'heure se dit à l'heure près, arrondie vers le haut comme `hms` :
     mieux vaut revenir un peu tard que devant une planète qui ne paie pas. */
  const bref = secs => secs >= 3600 ? Math.ceil(secs / 3600) + 'h'
    : Math.max(1, Math.ceil(secs / 60)) + 'm';

  const MUET = { txt: '', titre: '', bouton: '', href: '', mission: 0 };
  const shipId = k => Object.keys(OG_SHIPS).find(id => OG_SHIPS[id] === k);

  /* Le jeu remplit lui-même son formulaire de flotte quand on arrive par un
     lien qui porte les paramètres — c'est ce que fait sa page Galaxie, et ce
     que le panneau fait déjà pour ses propres actions. On ne clique donc
     rien et on n'écrit rien dans la page : on pose un lien, le joueur
     décide, le jeu fait le reste. Le trajet décrit est le premier à faire :
     la livraison, ou l'aller à vide qui amène les transporteurs. */
  function fleetHref(b) {
    const c = String(b.vers || '').match(/^(\d+):(\d+):(\d+)$/);
    if (!b.cp || !c || !b.mission) return '';
    const q = ['page=ingame', 'component=fleetdispatch', 'cp=' + b.cp,
      // ENH-238 : `t` vaut 3 quand la livraison vise une lune
      'galaxy=' + c[1], 'system=' + c[2], 'position=' + c[3], 'type=' + (b.t === 3 ? 3 : 1), 'mission=' + b.mission];
    if (b.lc) q.push('am' + shipId('lc') + '=' + b.lc);
    if (b.sc) q.push('am' + shipId('sc') + '=' + b.sc);
    // l'aller à vide ne porte rien : la charge part au voyage suivant
    const v = (b.charge || []).map(x => Math.max(0, Math.floor(+x || 0)));
    if (!b.base && v.some(x => x > 0)) q.push('cpcharge=' + [0, 1, 2].map(j => v[j] || 0).join('-'));
    /* ENH-207 : le chantier que cette charge paie voyage avec elle. La page
       Flotte le demandera en priorité : c'est elle qui sait que le joueur a
       suivi le bouton, et le stockage n'a pas le temps de répondre ici avant
       que la page se décharge. */
    const chantier = b.prio;
    if (chantier && !b.base && v.some(x => x > 0)) q.push('cpprio=' + [chantier.gid, chantier.tech, chantier.lvl].join('-'));
    /* ENH-311 : un lot de défense se compte, il n'a pas de niveau à viser.
       Il voyage quand même avec sa charge, pour que le panneau sache, pendant
       le vol, ce qu'elle vient payer. */
    const lot = b.lot;
    if (lot && /^\d+$/.test(lot.gid) && /^\d+$/.test(lot.tech) && +lot.n > 0 && !b.base && v.some(x => x > 0))
      q.push('cplot=' + [lot.gid, lot.tech, Math.floor(+lot.n)].join('-'));
    return location.pathname + '?' + q.join('&');
  }

  /* ENH-145 — la seule écriture dans un formulaire du jeu, choisie par le
     joueur le 2026-11-28 : le jeu ignore les ressources d'un lien, et les
     recopier à la main était tout ce qui restait d'un transport préparé.
     Le cadre est étroit exprès : la page Flotte, un lien du Copilote qui
     porte `cpcharge`, les trois champs de ressources, une seule fois. Les
     événements `input` et `change` préviennent le jeu que la valeur a changé,
     comme le ferait une saisie ; aucun clic, aucun envoi : partir reste un
     geste du joueur.
     On attend que les champs soient affichés : masqués, le jeu peut encore
     les réécrire en montrant leur étape. Un champ déjà rempli est au joueur. */
  const CHAMPS_CHARGE = ['metal', 'crystal', 'deuterium'];
  let chargeEtat = '-';
  function poseCharge() {
    if (chargeEtat !== '-' && chargeEtat !== 'attend') return;
    if (pageCourante() !== 'fleetdispatch') return;
    const brut = new URLSearchParams(location.search).get('cpcharge');
    if (brut == null) return;
    const v = String(brut).match(/^(\d+)-(\d+)-(\d+)$/);
    if (!v) { chargeEtat = 'illisible'; return; }
    const champs = CHAMPS_CHARGE.map(id => document.getElementById(id));
    if (champs.some(c => !c)) { chargeEtat = 'attend'; return; }
    if (champs.some(c => c.offsetParent === null)) { chargeEtat = 'attend'; return; }
    champs.forEach((c, j) => {
      const n = +v[j + 1];
      if (!n || +String(c.value || '').replace(/\D/g, '') > 0) return;
      c.value = String(n);
      c.dispatchEvent(new Event('input', { bubbles: true }));
      c.dispatchEvent(new Event('change', { bubbles: true }));
    });
    chargeEtat = 'posee';
  }

  /* ISS-164 — deuxième écriture permise, choisie par le joueur le 2026-11-28.
     Sur une page Flotte ouverte par un lien qui porte la mission Expédition,
     le jeu affiche une durée dans son menu mais garde 0 dans son état, et
     refuse l'envoi tant que le joueur n'a pas changé ce menu. On fait ce que
     faisait le joueur : régler le menu sur la durée visée, si le menu l'offre,
     puis envoyer `change`, que le jeu écoute pour relire la durée. Une fois,
     sur le menu visible, et sur ce seul menu. Aucun clic, aucun envoi. */
  const MENU_EXPO = 'expeditiontime';
  let dureeEtat = '-';
  function poseDureeExpo() {
    if (dureeEtat !== '-' && dureeEtat !== 'attend') return;
    if (pageCourante() !== 'fleetdispatch') return;
    const q = new URLSearchParams(location.search);
    const brut = q.get('cpexpo');
    if (brut == null || q.get('mission') !== '15') return;
    if (!/^\d+$/.test(brut)) { dureeEtat = 'illisible'; return; }
    const menu = document.getElementById(MENU_EXPO);
    if (!menu || menu.offsetParent === null) { dureeEtat = 'attend'; return; }
    const h = String(+brut);
    if (+h > 0 && Array.from(menu.options || []).some(o => o.value === h)) menu.value = h;
    menu.dispatchEvent(new Event('change', { bubbles: true }));
    dureeEtat = 'posee';
  }

  /* ISS-505 suite — quatrième écriture permise, choisie par le joueur le
     2026-12-11. Une carte de mise à l'abri dit une vitesse (10 % la nuit) que
     le lien de flotte du jeu ne sait pas porter ; le joueur l'oubliait, et le
     vol rentrait avant son réveil. La barre n'a pas de champ : la case se
     choisit d'un clic, que le jeu écoute. Une fois, sur la case de la vitesse
     du lien, puis la page relit la case choisie : si le jeu n'a pas suivi, le
     témoin le dit et on ne recommence pas. Aucun envoi. */
  let vitesseEtat = '-';
  function poseVitesse() {
    if (vitesseEtat !== '-' && vitesseEtat !== 'attend') return;
    if (pageCourante() !== 'fleetdispatch') return;
    const brut = new URLSearchParams(location.search).get('cpvitesse');
    if (brut == null) return;
    if (!/^\d{1,3}$/.test(brut)) { vitesseEtat = 'illisible'; return; }
    const barre = document.getElementById(VOLS.barre);
    if (!barre) { vitesseEtat = 'attend'; return; }
    const cases = Array.from(barre.querySelectorAll('.step'));
    const vise = cases.find(x => String(x.textContent || '').trim() === String(+brut));
    if (!vise) { vitesseEtat = 'hors barre'; return; }
    if (!vise.classList.contains('selected')) vise.click();
    vitesseEtat = vise.classList.contains('selected') ? 'posee' : 'refusee';
  }

  /* ENH-228 — troisième écriture permise, choisie par le joueur le 2026-11-30.
     Une carte Ressources en trop qui conseille « Construire 121 lasers
     lourds » ouvre la page Défense (ou Chantier spatial) sur la case
     (`openTech`, que le jeu sait ouvrir) avec la quantité sous un nom à nous
     (`cpnombre`). La case est entourée comme celles du plan, et le champ
     « Nombre » de son panneau reçoit la quantité, comme une saisie. Le cadre
     est étroit exprès : ces deux pages, la planète du lien, la case du lien,
     ce seul champ, une seule fois, et seulement s'il est vide. Aucun clic :
     construire reste un geste du joueur. */
  const CHAMP_NOMBRE = 'build_amount';
  const PAGES_NOMBRE = ['defenses', 'shipyard'];
  /** La case et la quantité que porte le lien, ou null : { id, n }. */
  function commandeDuLien() {
    if (PAGES_NOMBRE.indexOf(pageCourante()) < 0) return null;
    const q = new URLSearchParams(location.search);
    const id = q.get('openTech') || '', n = q.get('cpnombre') || '', cp = q.get('cp');
    // l'identifiant entre dans un sélecteur et le nombre dans un champ : des entiers, ou rien
    if (!/^\d+$/.test(id) || !/^\d{1,9}$/.test(n) || !(+n > 0)) return null;
    // le lien nomme sa planète : changer de planète garde l'URL, pas la commande
    if (cp != null && String(cp) !== String(meta('planet-id'))) return null;
    /* ISS-650 : une foreuse porte ce que la planète doit garder d'énergie
       (satellites, prochaines mines) et ce qu'elle consomme. Illisibles, la
       foreuse ne se remplit pas : sans eux, rien ne la borne. */
    if (id === ID_FOREUSE) {
      const garde = q.get('cpgarde') || '', parE = q.get('cpe') || '';
      if (!/^\d{1,9}$/.test(garde) || !/^\d{1,4}$/.test(parE) || !(+parE > 0)) return null;
      return { id, n: +n, garde: +garde, parE: +parE };
    }
    return { id, n: +n };
  }
  const ID_FOREUSE = '217';
  /* ISS-650 : le nombre de foreuses que la carte a calculé part d'une énergie
     relue plus tôt ; le jeu, lui, dit celle de maintenant. Le champ n'en
     reçoit jamais plus que ce que l'énergie paie au-delà de ce que la planète
     garde, et un encart le dit quand il en retire. */
  function foreusesPayees(l) {
    const e = document.getElementById('resources_energy');
    const brut = e && e.dataset && e.dataset.raw;
    if (brut == null || !/^-?\d+$/.test(String(brut))) return { n: 0, pourquoi: "énergie du jeu illisible : aucune foreuse remplie" };
    const libre = +brut - l.garde, n = Math.max(0, Math.min(l.n, Math.floor(libre / l.parE)));
    if (n >= l.n) return { n };
    const qte = x => Math.round(x).toLocaleString('fr-FR');
    return { n, pourquoi: `Énergie du jeu ${qte(+brut)}, dont ${qte(l.garde)} à garder (satellites, boosteur, prochaines mines) : `
      + (n ? `${n} foreuse${n > 1 ? 's' : ''} au plus, pas ${l.n}.` : `aucune foreuse, pas ${l.n}.`) };
  }
  function ditForeuses(champ, txt) {
    const hote = champ.parentNode;
    if (!hote) return;
    let note = hote.children ? Array.from(hote.children).find(c => c.className === 'copilote-foreuses') : null;
    if (!note) { note = document.createElement('div'); note.className = 'copilote-foreuses'; hote.appendChild(note); }
    note.textContent = txt;
  }
  let nombreEtat = '-';
  function poseNombre() {
    if (nombreEtat !== '-' && nombreEtat !== 'attend') return;
    const l = commandeDuLien();
    if (!l) return;
    /* Le panneau de détail arrive après la page, et le joueur peut en ouvrir
       un autre entre-temps : le champ n'est celui de la case qu'une fois le
       panneau de cette case affiché. */
    const det = document.getElementById('technologydetails');
    const champ = document.getElementById(CHAMP_NOMBRE);
    if (!det || String(det.dataset.technologyId) !== l.id || !champ || champ.offsetParent === null) { nombreEtat = 'attend'; return; }
    if (+String(champ.value || '').replace(/\D/g, '') > 0) { nombreEtat = 'au joueur'; return; }
    let n = l.n;
    if (l.id === ID_FOREUSE) {
      const f = foreusesPayees(l);
      if (f.pourquoi) ditForeuses(champ, f.pourquoi);
      if (!(f.n >= 1)) { nombreEtat = 'sans-energie'; return; }
      n = f.n;
    }
    champ.value = String(n);
    champ.dispatchEvent(new Event('input', { bubbles: true }));
    champ.dispatchEvent(new Event('change', { bubbles: true }));
    /* ISS-272 : le jeu vide ce champ dès qu'il reprend le focus
       (`onfocus="clearInput(this)"`), et il le lui donne en ouvrant le
       panneau. Revenir sur la page rendait le focus au champ, le vidait, et
       Construire lisait `'' || 1` : une seule pièce. Le champ garde son
       nombre s'il n'a plus le focus ; le joueur qui clique dedans pour taper
       le vide comme avant. */
    if (document.activeElement === champ) champ.blur();
    nombreEtat = 'posee';
  }

  /* ENH-240 — sous la case choisie de la barre de vitesse de la page Flotte,
     une ligne : vol total, arrivée, retour, deutérium. Le briefing du jeu dit
     tout cela plus haut, mais séparément et sans le temps d'expédition dans
     la durée : le joueur qui clique une vitesse pour rentrer à 6 h ou à 8 h
     lit la réponse là où il a cliqué. Rien n'est lu ailleurs que dans ce que
     le jeu affiche (durée, consommation, case choisie, temps d'expédition ou
     de stationnement), rien n'est écrit dans ses champs : une ligne à nous,
     refaite quand le briefing change. */
  let volsErr = '', volsEl = null, gesteErr = '';
  const VOLS = { duree: 'duration', conso: 'consumption', barre: 'speedPercentage',
    expo: 'expeditiontime', tenue: 'holdingtime' };
  const MISSIONS_JEU = [1, 2, 3, 4, 5, 6, 7, 8, 9, 14, 15];
  // Stationner et Coloniser ne reviennent pas : pas de retour à annoncer.
  const SANS_RETOUR = [4, 7];

  /** « 1:02:03 h » ou « 1j 2:03:04 h » en secondes, ou null. */
  function dureeDuJeu(txt) {
    const m = String(txt || '').match(/(?:(\d+)\s*[jd]\s*)?(\d+):(\d{2}):(\d{2})/);
    return m ? (+(m[1] || 0)) * 86400 + (+m[2]) * 3600 + (+m[3]) * 60 + (+m[4]) : null;
  }
  /** Le premier nombre d'un texte du jeu (« 3.580 (1%) » → 3580), ou null. */
  const nombreDuJeu = txt => { const m = String(txt || '').match(/\d[\d.\s]*/); return m ? +m[0].replace(/\D/g, '') : null; };

  /** Ce que le briefing affiche, ou null tant qu'il n'y a pas de vol à lire. */
  function briefingLu() {
    const d = document.getElementById(VOLS.duree), barre = document.getElementById(VOLS.barre);
    if (!d || !barre) return null;
    const aller = dureeDuJeu(d.textContent);
    const choisie = Array.from(barre.querySelectorAll('.step')).find(x => x.classList.contains('selected'));
    if (!aller || !choisie) return null;
    let mission = 0;
    for (const n of MISSIONS_JEU) {
      const bt = document.getElementById('missionButton' + n);
      if (bt && bt.classList.contains('selected')) { mission = n; break; }
    }
    const menu = mission === 15 ? document.getElementById(VOLS.expo) : mission === 5 ? document.getElementById(VOLS.tenue) : null;
    const c = document.getElementById(VOLS.conso);
    return { aller, choisie, mission, retour: SANS_RETOUR.indexOf(mission) < 0,
      tenueH: menu ? Math.max(0, +menu.value || 0) : 0, fuel: c ? nombreDuJeu(c.textContent) : null,
      hote: barre.parentNode };
  }

  /** Une heure dans le mode des heures, avec le jour quand ce n'est plus aujourd'hui. */
  function heureVol(epoch, dec) {
    const srv = heuresMode !== 'local' && dec != null;
    const off = srv ? dec : -new Date(epoch * 1000).getTimezoneOffset() * 60;
    const jours = Math.floor((epoch + off) / 86400) - Math.floor((Date.now() / 1000 + off) / 86400);
    const h = srv ? heureServeur(Math.floor(epoch), dec, false) : heureIci(Math.floor(epoch), false);
    return jours > 0 ? h + ' (+' + jours + ' j)' : h;
  }
  const dureeCourte = s => {
    const j = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
    return (j ? j + 'j ' : '') + h + 'h' + d2(m);
  };

  /** Les morceaux de la ligne, pour la vitesse choisie. */
  function volsTexte(b, now, dec) {
    const total = b.retour ? 2 * b.aller + b.tenueH * 3600 : b.aller;
    const dont = b.tenueH ? ' (dont ' + b.tenueH + ' h ' + (b.mission === 15 ? 'd\'expédition' : 'sur place') + ')' : '';
    return ['Vol ' + dureeCourte(total) + dont, 'arrivée ' + heureVol(now + b.aller, dec),
      b.retour ? 'retour ' + heureVol(now + total, dec) : null,
      b.fuel != null ? b.fuel.toLocaleString('fr-FR') + ' deut.' : null].filter(Boolean);
  }

  /* La ligne se centre sous la case choisie, sans sortir du cadre de la
     barre : la case de 100 % est au bord. La flèche, elle, reste sur la case. */
  function placeVols(el, ligne, b) {
    if (!b.choisie.getBoundingClientRect || !el.getBoundingClientRect) return;
    const rc = b.choisie.getBoundingClientRect(), re = el.getBoundingClientRect();
    const centre = rc.left + rc.width / 2 - re.left, w = ligne.offsetWidth || 0, W = el.clientWidth || re.width;
    const gauche = Math.max(0, Math.min(centre - w / 2, W - w));
    const g = Math.round(gauche) + 'px', f = Math.round(centre - gauche) + 'px';
    if (ligne.style.left !== g) ligne.style.left = g;
    if (ligne.style.getPropertyValue && ligne.style.getPropertyValue('--cp-fleche') !== f) ligne.style.setProperty('--cp-fleche', f);
  }

  function peintVols() {
    if (pageCourante() !== 'fleetdispatch') return;
    const b = briefingLu();
    if (!b || !b.hote) { if (volsEl) { volsEl.remove(); volsEl = null; } return; }
    // Le jeu peut refaire son étape : une ligne qu'il a sortie de la page est à reposer.
    const vieux = volsEl && volsEl.parentNode === b.hote ? volsEl : null;
    const morceaux = volsTexte(b, Date.now() / 1000, decalageServeur());
    // On ne refait la ligne que si ce qu'elle dit change : la page ne bouge pas pour rien.
    const cle = morceaux.join(' · ');
    if (!vieux || vieux.dataset.cle !== cle) {
      if (volsEl) volsEl.remove();
      const el = volsEl = b.hote.appendChild(document.createElement('div'));
      el.className = 'copilote-vols';
      el.dataset.cle = cle;
      const ligne = el.appendChild(document.createElement('span'));
      ligne.className = 'cp-vol-ligne';
      ligne.title = 'Copilote : à la vitesse choisie, en partant maintenant';
      morceaux.forEach((x, i) => {
        const sp = ligne.appendChild(document.createElement('span'));
        if (i === 0) sp.className = 'cp-vol-total';
        sp.textContent = x;
      });
    }
    placeVols(volsEl, volsEl.children[0], b);
  }

  /* ENH-644 : une page lue fait foi. Une page Flotte ouverte par une carte
     porte dans son lien les vaisseaux demandés (`am<id>=n`) ; quand ses cases
     en montrent moins, l'encart le dit avant que le joueur ne cherche, et le
     panneau recompose la carte sur ce relevé. Une page à moitié chargée (ni
     case ni avertissement) ne dit rien. Un marquage : aucun champ touché. */
  const NOM_VAISSEAU = {};
  for (const [nom, k] of Object.entries(OG_SHIP_NOMS)) if (!NOM_VAISSEAU[k]) NOM_VAISSEAU[k] = nom;
  let gesteEl = null;
  function demandeDuLien() {
    const o = {};
    for (const [k, v] of new URLSearchParams(location.search)) {
      const m = /^am(2\d\d)$/.exec(k);
      if (m && /^\d+$/.test(v) && +v > 0) o[m[1]] = +v;
    }
    return o;
  }
  function gesteTexte() {
    if (pageCourante() !== 'fleetdispatch') return '';
    const dem = demandeDuLien();
    if (!Object.keys(dem).length) return '';
    const sol = vaisseauxLus(), vide = !Object.keys(sol).length && flotteVideLue();
    if (!Object.keys(sol).length && !vide) return '';
    const manque = Object.keys(dem).filter(id => dem[id] > (sol[id] || 0));
    if (!manque.length) return '';
    const nom = id => NOM_VAISSEAU[OG_SHIPS[id]] || ('vaisseau ' + id);
    const lignes = manque.map(id => nom(id) + ' : ' + (sol[id] || 0) + ' au sol, ' + dem[id] + ' demandés');
    return (vide ? 'Il n\'y a aucun vaisseau sur cette planète. ' : 'La page ne montre pas ce que la carte demandait. ')
      + lignes.join(' · ') + '. Le copilote recalcule la carte.';
  }
  function peintGeste() {
    const txt = gesteTexte();
    const hote = txt ? document.querySelector('#middle .maincontent') : null;
    if (!hote) { if (gesteEl) { gesteEl.remove(); gesteEl = null; } return; }
    if (gesteEl && gesteEl.parentNode === hote && gesteEl.dataset.cle === txt) return;
    if (gesteEl) gesteEl.remove();
    const el = gesteEl = document.createElement('div');
    el.className = 'copilote-geste';
    el.dataset.cle = txt;
    el.textContent = txt;
    el.title = 'Copilote : la page Flotte lue fait foi';
    hote.insertBefore(el, hote.children[0] || null);
  }

  /* Page Ferrailleur (demande de Wilfried, 2026-12-03). Le jeu refuse un lot
     qui rendrait plus que la place libre des entrepôts, sans dire de combien
     ni à cause de quelle ressource. L'encart le chiffre avant le clic, type
     par type : ce que rapporte le lot entier au taux affiché, combien tiennent
     dans la place libre et quelle ressource bloque, et, quand le panneau en
     conseille une, la vente du plan. Il ne lit que ce que la page affiche
     (quantités des cases, taux de l'offre, stocks et capacités de la barre de
     ressources) et n'écrit rien dans ses champs. */
  /* Fenêtre de choix d'une technologie de forme de vie (demande de Wilfried,
     2026-12-12), relevée sur s284-fr : une couche `.lfresearchlayer` liste en
     tête la technologie de la race de la planète, à 100 % avec « Sélectionner »
     (gratuite), puis quatre technologies de races découvertes, chacune à
     prendre contre des artéfacts. Celle qui double la gratuite n'a pas de
     bouton : le jeu ne la vend pas deux fois. L'encart désigne la mieux notée
     pour le profil, d'après l'effet que le jeu décrit en toutes lettres ; il ne
     clique rien et laisse les boutons du jeu tels quels. */
  const LF_CHOIX = { couche: '.lfresearchlayer', item: '.lfresearchlayer .lifeform-item', titre: 'h3',
    texte: '.lifeform-item-wrapper p', hote: '.lifeform-item-wrapper', gratuit: '.select-button-100',
    payant: '.selectArtifacts', icone: '.lifeform-research-item-icon' };
  let lfChoix = null, lfChoixErr = '', lfChoixPoses = 0;
  const lfTexte = t => String(t || '').replace(/[`’]/g, "'").replace(/\s+/g, ' ').trim();
  /**
   * Note chaque technologie proposée et désigne la meilleure parmi celles
   * qu'on peut prendre. Pure : les options viennent de la page, `c` du panneau.
   * @param {object[]} options `{ id, nom, texte, gratuit, prix, prenable }`
   * @param {object} c ce que publie le panneau (`choixTechnoData`)
   * @param {string|null} race la race de la planète ouverte
   * @returns {{notes: object[], meilleure: object|null}}
   */
  function noteTechnos(options, c, race) {
    const neutre = c.neutre != null ? +c.neutre : 2;
    const deCls = (c.classes || {})[c.cls] || [];
    const notes = options.map(o => {
      const txt = (o.nom + ' ' + o.texte).toLowerCase();
      let m = null;
      for (const x of c.motifs || []) { try { if (new RegExp(x.re, 'i').test(txt)) { m = x; break; } } catch (e) {} }
      const poids = m && c.poids && c.poids[m.cat] != null ? +c.poids[m.cat] : neutre;
      const classe = m && deCls.includes(m.cat) ? (+c.bonusClasse || 0) : 0;
      const raceO = Object.keys(c.prefixes || {}).find(k => String(o.id).startsWith(c.prefixes[k])) || null;
      const sienne = !!(race && raceO === race);
      const note = poids * 10 + (m ? +m.force || 0 : 0) + classe + (sienne ? +c.bonusRace || 0 : 0);
      return Object.assign({}, o, { cat: m ? m.cat : '', quoi: m ? m.quoi : '', poids, classe: !!classe, sienne, note });
    });
    // à note égale, la gratuite d'abord : elle garde les artéfacts
    const meilleure = notes.filter(n => n.prenable)
      .sort((a, b) => b.note - a.note || (b.gratuit ? 1 : 0) - (a.gratuit ? 1 : 0))[0] || null;
    return { notes, meilleure };
  }
  function peintChoixTechno() {
    const items = [...document.querySelectorAll(LF_CHOIX.item)];
    if (!items.length || !lfChoix || !Array.isArray(lfChoix.motifs)) {
      // la couche refermée emporte nos lignes avec elle ; il ne reste que le cas d'un réglage retiré
      if (lfChoixPoses) for (const e of document.querySelectorAll('.copilote-lfchoix')) e.remove();
      lfChoixPoses = 0;
      return;
    }
    const options = items.map(it => {
      const h = it.querySelector(LF_CHOIX.titre), p = it.querySelector(LF_CHOIX.texte);
      const ic = it.querySelector(LF_CHOIX.icone), g = it.querySelector(LF_CHOIX.gratuit), a = it.querySelector(LF_CHOIX.payant);
      const id = (a && a.dataset.technologyId) || ((ic && String(ic.className).match(/lifeformTech(\d+)/)) || [])[1] || '';
      const titre = lfTexte(h && h.textContent), nom = titre.split(/\s*:\s*/).slice(1).join(' : ') || titre;
      return { it, id: String(id), nom, texte: lfTexte(p && p.textContent), gratuit: !!g,
        prix: a ? +a.dataset.artifactsCost || null : null, prenable: !!g || !!(a && a.dataset.enabled !== 'false') };
    });
    const gratuites = new Set(options.filter(o => o.gratuit).map(o => o.id));
    const { notes, meilleure } = noteTechnos(options, lfChoix, (lfChoix.races || {})[meta('planet-id')] || null);
    const pour = [...new Set([lfChoix.style, (lfChoix.nomsClasses || {})[lfChoix.cls]].filter(Boolean))].join(', ');
    for (const n of notes) {
      const hote = n.it.querySelector(LF_CHOIX.hote);
      if (!hote) continue;
      const top = meilleure && n === meilleure;
      let txt;
      if (top) {
        txt = '★ Copilote : le meilleur choix' + (pour ? ' pour ton profil (' + pour + ')' : '') + '. '
          + (n.quoi ? 'Sert ' + n.quoi + (n.classe ? ', que ta classe renforce' : '') + '. ' : 'Effet non reconnu, note neutre. ')
          /* question de Wilfried : « je suis sur une planète deut, j'augmente le métal ? » — le
             bonus vaut pour l'empire, la vocation de la planète qui l'accueille n'y change rien */
          + (/toutes les plan[eè]tes/i.test(n.texte) ? 'Le bonus vaut pour toutes tes planètes, pas pour celle-ci seulement. ' : '')
          + (n.gratuit ? 'Gratuite : prends-la avec « Sélectionner », garde tes artéfacts.' : 'Coûte ' + (n.prix || '?') + ' artéfacts.');
      } else if (!n.prenable && gratuites.has(n.id)) {
        txt = 'Copilote : déjà proposée gratuitement en haut de la fenêtre, d\'où l\'absence de bouton.';
      } else {
        const egal = meilleure && n.quoi && n.poids === meilleure.poids;
        txt = 'Copilote : ' + (n.quoi ? 'sert ' + n.quoi + ', poids ' + n.poids + ' sur 3 pour ton profil'
          + (egal ? ' comme le choix conseillé, mais ' + (n.classe === meilleure.classe ? 'd\'effet moins direct' : 'sans le renfort de ta classe') : '') : 'effet non reconnu') + '.';
      }
      const cle = (top ? 'top|' : '') + txt;
      let e = [...hote.children].find(x => String(x.className).split(' ').includes('copilote-lfchoix'));
      if (e && e.dataset.cle === cle) continue;
      if (e) e.remove();
      /* Juste sous la description : le bouton du jeu se pose en bas à droite
         du bloc, par-dessus tout ce qu'on ajouterait en fin (vu en jeu). */
      const desc = n.it.querySelector(LF_CHOIX.texte), kids = [...hote.children], i = desc ? kids.indexOf(desc) : -1;
      e = hote.insertBefore(document.createElement('div'), i >= 0 ? kids[i + 1] || null : kids[0] || null);
      e.className = 'copilote-lfchoix' + (top ? ' cp-lfc-top' : '');
      e.dataset.cle = cle;
      e.textContent = txt;
    }
    lfChoixPoses = notes.length;
  }
  let ferrailleEl = null, ferrailleErr = '';
  const ferrailleNb = t => { const n = parseInt(String(t || '').replace(/[^\d]/g, ''), 10); return Number.isFinite(n) ? n : null; };
  /* La capacité est la deuxième valeur de l'infobulle de la barre (après
     « Disponible ») : on la prend par sa place, pas par son libellé, qui
     change avec la langue du serveur. */
  function capaciteLue(id) {
    const e = document.getElementById(id + '_box');
    const tip = e ? (e.getAttribute('data-tooltip-title') || (e.dataset && e.dataset.tooltipTitle) || '') : '';
    const v = [...String(tip).matchAll(/<td[^>]*>\s*(?:<span[^>]*>)?\s*([\d.,\s  ]+)\s*</gi)].map(m => ferrailleNb(m[1]));
    return v.length >= 2 && v[1] != null ? v[1] : null;
  }
  /**
   * Le calcul de l'encart, sans DOM : une ligne par type en stock.
   * @param {Array<{id:string, n:number}>} items les cases de l'onglet ouvert
   * @param {number} taux part du coût rendue (0,35 sans négociation)
   * @param {Object<string, number[]>} couts coût de construction par identifiant du jeu
   * @param {number[]|null} libre place libre [métal, cristal, deutérium], null si inconnue
   * @param {Object<string, number>} vente vente conseillée par le panneau
   */
  function estimeFerraille(items, taux, couts, libre, vente) {
    const lignes = [];
    for (const { id, n } of items) {
      const c = couts[id];
      if (!c || !(n > 0)) continue;
      const un = c.map(x => x * taux);
      // 45 000 × 0,35 × 2 vaut 31 499,999… en flottant : on arrondit avant de tronquer
      const tout = un.map(x => Math.floor(Math.round(x * n * 1e6) / 1e6));
      let max = n, bloque = -1;
      if (libre) for (let j = 0; j < 3; j++) {
        if (!(un[j] > 0)) continue;
        const k = Math.floor(libre[j] / un[j]);
        if (k < max) { max = k; bloque = j; }
      }
      lignes.push({ id, n, un, tout, max: libre ? Math.max(0, max) : null, bloque, conseil: (vente && vente[id]) || 0 });
    }
    return lignes;
  }
  const RES_COURT = ['M', 'C', 'D'];
  function peintFerraille() {
    const hote = document.getElementById(FERRAILLE.hote);
    const f = ferraille;
    if (!hote || !f || !f.couts) { if (ferrailleEl) { ferrailleEl.remove(); ferrailleEl = null; } return; }
    const defense = !!hote.querySelector(FERRAILLE.ongletDefense);
    const items = casesFerraille(defense ? 'defense' : 'vaisseaux') || [];
    const offre = hote.querySelector(FERRAILLE.offre);
    const pct = offre ? ferrailleNb(offre.textContent) : null;
    const taux = pct != null && pct > 0 && pct <= 100 ? pct / 100 : (f.taux || 0.35);
    const ici = meta('planet-id');
    const capsPanneau = (f.caps || {})[ici] || null;
    const caps = ['metal', 'crystal', 'deuterium'].map((r, j) => capaciteLue(r) ?? (capsPanneau ? capsPanneau[j] : null));
    const stock = ['metal', 'crystal', 'deuterium'].map(rawRes);
    const libre = caps.every(x => x != null) && stock.every(x => x != null) ? caps.map((x, j) => Math.max(0, x - stock[j])) : null;
    const lignes = estimeFerraille(items, taux, f.couts, libre, (f.vente || {})[ici]);
    const noms = f.noms || {};
    const somme = lignes.reduce((a, l) => a.map((x, j) => x + l.tout[j]), [0, 0, 0]);
    const cle = JSON.stringify([defense, taux, libre, lignes.map(l => [l.id, l.n, l.max, l.conseil])]);
    if (ferrailleEl && ferrailleEl.parentNode === hote && ferrailleEl.dataset.cle === cle) return;
    if (ferrailleEl) ferrailleEl.remove();
    const el = ferrailleEl = hote.appendChild(document.createElement('div'));
    el.className = 'copilote-ferraille';
    el.dataset.cle = cle;
    const tete = el.appendChild(document.createElement('div'));
    tete.className = 'cp-fer-tete';
    tete.textContent = 'Copilote · ce que rapporte la ferraille, au taux de ' + Math.round(taux * 100) + ' %';
    const place = el.appendChild(document.createElement('div'));
    place.className = 'cp-fer-place';
    place.textContent = libre
      ? 'Place libre dans les entrepôts : ' + libre.map((x, j) => RES_NOMS[j] + ' ' + qte(x)).join(' · ')
      : 'Place libre inconnue : ouvre le panneau du Copilote pour la calculer.';
    if (!lignes.length) {
      const vide = el.appendChild(document.createElement('div'));
      vide.className = 'cp-fer-vide';
      vide.textContent = defense ? 'Aucune défense à mettre à la ferraille ici.' : 'Aucun vaisseau à mettre à la ferraille ici.';
      return;
    }
    const tab = el.appendChild(document.createElement('table'));
    const ent = tab.appendChild(document.createElement('tr'));
    for (const h of [defense ? 'Défense' : 'Vaisseau', 'Tu en as', 'Tout rendrait', 'Tient dans les entrepôts', 'Conseil']) {
      const th = ent.appendChild(document.createElement('th')); th.textContent = h;
    }
    for (const l of lignes) {
      const tr = tab.appendChild(document.createElement('tr'));
      tr.dataset.technology = l.id;
      const cellule = (txt, cls, titre) => { const td = tr.appendChild(document.createElement('td')); td.textContent = txt; if (cls) td.className = cls; if (titre) td.title = titre; return td; };
      cellule(noms[l.id] || ('Case ' + l.id));
      cellule(qte(l.n));
      cellule(l.tout.map((x, j) => x > 0 ? qte(x) + ' ' + RES_COURT[j] : '').filter(Boolean).join(' · ') || '0', null,
        'Un seul rend ' + l.un.map((x, j) => qte(x) + ' ' + RES_NOMS[j]).join(', '));
      if (l.max == null) cellule('?');
      else if (l.max >= l.n) cellule('tous', 'cp-fer-ok');
      else cellule(qte(l.max) + ' au plus : ' + RES_NOMS[l.bloque] + ' plein', l.max ? 'cp-fer-limite' : 'cp-fer-bloque');
      cellule(l.conseil ? 'en vendre ' + qte(Math.min(l.conseil, l.n)) : '—', l.conseil ? 'cp-fer-conseil' : null);
    }
    /* ENH-604 : la vente conseillée, bornée comme la colonne la dit et par
       la place libre, pour que le jeu n'ait rien à refuser. */
    const aVendre = lignes.map(l => [l.id, Math.min(l.conseil, l.n, l.max == null ? l.n : l.max)]).filter(([, n]) => n > 0);
    if (aVendre.length) {
      const b = el.appendChild(document.createElement('button'));
      b.type = 'button';
      b.className = 'cp-fer-remplir';
      b.textContent = 'Remplir le conseil (' + qte(aVendre.reduce((a, [, n]) => a + n, 0)) + ')';
      b.title = 'Remplit les champs du jeu ; « Mettre à la ferraille » reste ton clic.';
      b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); remplitFerraille(aVendre); });
    }
    const pied = el.appendChild(document.createElement('div'));
    pied.className = 'cp-fer-pied';
    pied.textContent = 'Tout vendre rendrait ' + somme.map((x, j) => qte(x) + ' ' + RES_NOMS[j]).join(', ')
      + '. La vente reste ton clic ; le Copilote ne négocie pas (antimatière).';
  }

  /* ENH-604 — cinquième exception d'écriture, choisie par Wilfried le
     2026-12-16 : au clic du joueur sur « Remplir le conseil », les champs du
     Ferrailleur reçoivent la vente conseillée. Le jeu (breakerObj) ne lit pas
     la valeur affichée mais l'attribut `data-quantity` du champ, et c'est la
     sortie d'un champ (`focusout`) qui lui fait chiffrer l'offre et rallumer
     « Mettre à la ferraille » : un seul `focusout` suffit, sa demande d'offre
     relit tous les champs. Pas de `focus`, qui viderait le champ. Le
     Copilote ne clique ni la vente ni la négociation. */
  let ferrailleRemplie = '-';
  function remplitFerraille(aVendre) {
    let dernier = null;
    for (const [id, n] of aVendre) {
      const champ = document.getElementById(FERRAILLE.champ + id);
      if (!champ || champ.disabled) continue;
      champ.value = String(n);
      champ.setAttribute('data-quantity', String(n));
      dernier = champ;
    }
    if (dernier) dernier.dispatchEvent(new Event('focusout', { bubbles: true }));
    ferrailleRemplie = dernier ? 'posee' : 'aucun champ';
  }

  /* ENH-207 — la page Flotte ouverte par le bouton Livrer demande au panneau
     le chantier que cette livraison paie. Sans cela, la livraison arrivait et
     plus rien ne rappelait de lancer le chantier, ni ne gardait ses
     ressources : une priorité fait les deux, et sort d'elle-même une fois le
     niveau atteint. La demande est marquée `monte` : le panneau ne s'en sert
     jamais pour baisser une cible plus haute. Une fois par page, et seulement
     dans le stockage de l'extension : rien n'est écrit dans le jeu. */
  let prioLivEtat = '-';
  function demandePrioLivree() {
    if (prioLivEtat !== '-') return;
    if (pageCourante() !== 'fleetdispatch') return;
    const brut = new URLSearchParams(location.search).get('cpprio');
    if (brut == null) return;
    const m = String(brut).match(/^(\d+)-(\d+)-(\d+)$/);
    if (!m || +m[3] < 1) { prioLivEtat = 'illisible'; return; }
    prioLivEtat = 'demandee';
    const e = { gid: m[1], tech: +m[2], lvl: +m[3], at: Date.now(), monte: true };
    chrome.storage.local.get('prioAsk', v => {
      try {
        const l = Array.isArray(v && v.prioAsk) ? v.prioAsk : [];
        const d = demandeDe(l, e.gid, e.tech);
        // une demande plus haute attend encore le panneau : c'est elle qui compte
        if (d && d.lvl >= e.lvl) { prioLivEtat = 'deja plus haute'; return; }
        chrome.storage.local.set({ prioAsk: l.filter(x => x !== d).concat([e]) }, () => {
          if (chrome.runtime.lastError) prioLivEtat = 'non enregistrée';
        });
      } catch (err) { prioLivEtat = 'erreur'; }
    });
  }

  /* ENH-311 — la page Flotte ouverte par la livraison d'un lot de défense le
     dit au panneau : pendant le vol, la carte « Livraison en route » nomme ce
     lot, que le plan du jour ne connaît pas. Comme la priorité ci-dessus :
     une demande dans le stockage de l'extension, une fois par page, rien
     d'écrit dans le jeu. Les dernières seulement : le panneau les relève. */
  const LIV_ASK_MAX = 20;
  let lotLivEtat = '-';
  function demandeLotLivre() {
    if (lotLivEtat !== '-') return;
    if (pageCourante() !== 'fleetdispatch') return;
    const brut = new URLSearchParams(location.search).get('cplot');
    if (brut == null) return;
    const m = String(brut).match(/^(\d+)-(\d+)-(\d+)$/);
    if (!m || +m[3] < 1) { lotLivEtat = 'illisible'; return; }
    lotLivEtat = 'demandee';
    const e = { gid: m[1], tech: +m[2], n: +m[3], at: Date.now() };
    chrome.storage.local.get('livAsk', v => {
      try {
        const l = Array.isArray(v && v.livAsk) ? v.livAsk : [];
        chrome.storage.local.set({ livAsk: l.concat([e]).slice(-LIV_ASK_MAX) }, () => {
          if (chrome.runtime.lastError) lotLivEtat = 'non enregistrée';
        });
      } catch (err) { lotLivEtat = 'erreur'; }
    });
  }

  /* Le chantier que paierait une livraison vers cette page : la planète, la
     tuile du détail ouvert et le niveau suivant — celui d'après le chantier en
     cours, s'il y en a un. Rien pour une case qui se compte (vaisseau,
     défense), ni quand le joueur vise déjà au moins aussi haut.
     @returns {{gid:string, tech:string, lvl:number}|null} */
  function chantierLivre(det) {
    const gid = String(meta('planet-id') || ''), tech = String((det && det.dataset.technologyId) || '');
    if (!/^\d+$/.test(gid) || !/^\d+$/.test(tech)) return null;
    const li = document.querySelector('li.technology[data-technology="' + tech + '"]');
    if (!li) return null;
    const t = lireTuile(li, {});
    if (t.compte || t.niv == null) return null;
    const vise = t.actif && /^\d+$/.test(t.vise) ? +t.vise : 0;
    const lvl = Math.max(t.niv, vise) + 1;
    const connue = prioVisee(gid, tech, asks);
    if (connue != null && connue >= lvl) return null;
    return { gid, tech, lvl };
  }

  /* Pourquoi la ligne de livraison se tait, en un mot, pour le témoin d'état.
     Un silence sans raison affichée se diagnostique en devinant, et deviner
     a déjà coûté deux allers-retours. */
  let livNote = 'rien à dire';

  /* L'autre sortie : attendre la production locale, ou se faire livrer. Le
     panneau a publié, pour chaque planète voisine, son stock, ses
     transporteurs et le temps de vol jusqu'ici ; il reste à voir laquelle
     couvre ce qui manque. Une livraison n'est pas plafonnée par le hangar,
     donc elle vaut aussi quand l'attente est annoncée infinie — et même plus
     lente que la production, elle se dit : c'est au joueur de trancher, lui
     seul sait ce que sa flotte a d'autre à faire.
     `partager` : quand personne ne couvre seul, se partager entre planètes ;
     `lot` : la charge est déjà dite au-dessus, le bouton reste court.
     @returns {object} { txt, href, mission } — txt vide si personne ne peut livrer */
  function delivery(miss, worst, chantier, partager, lot) {
    const d = donors[meta('planet-id')];
    const sum = miss.reduce((a, b) => a + b, 0);
    livNote = sum <= 0 ? 'rien ne manque' : !cargo ? 'charge ancienne' : !d ? 'aucune donneuse' : 'stock';
    if (!d || !cargo || sum <= 0) return MUET;
    let best = null;
    for (const s of d) {
      if (miss.some((m, j) => m > s.st[j])) continue;
      const fl = flotteDe(s, miss);
      if (!fl) continue;
      if (!fl.sec || (best && fl.sec >= best.sec)) continue;
      best = { ...fl, n: s.n, base: s.base, cp: s.cp, vers: s.vers, mission: s.mission, t: s.t };
    }
    if (!best) {
      if (partager) return partage(miss, worst, d, chantier, lot);
      /* ENH-315 : un lot ne se finit que d'une seule planète. Des parts
         livrées de cinq planètes laissaient le lot inachevé, et une pastille
         qui n'envoyait qu'un GT et 787 deutérium ne servait à rien (constaté
         par Wilfried le 2026-12-02). On le dit, sans bouton. */
      if (!lot) return MUET;
      if (livNote === 'stock') livNote = 'aucune ne couvre seule';
      return { ...MUET, txt: 'Aucune planète ne peut livrer seule tout le lot',
        titre: `Il manque ${chargeTxt(miss, qte)} : aucune planète n'a à la fois ce stock, le deutérium du vol et les transporteurs à quai pour le porter` };
    }
    livNote = hms(best.sec);
    const flotte = flotteTxt(best);
    const charge = chargeTxt(miss, qte);
    const chargeCourte = chargeTxt(miss, court);
    const vide = best.base ? ` — à envoyer d'abord à vide depuis ${best.base}` : '';
    /* Trois morceaux, chacun à sa place : la phrase courte dit d'où et en
       combien de temps, le bouton dit ce qu'il prépare, et le détail au chiffre
       près attend le survol. L'encart tenait trois lignes et un gros bouton
       pour dire la même chose. */
    return {
      txt: (best.sec >= worst ? 'livraison plus lente que ta production : ' + hms(best.sec)
        : 'ou livré en ' + hms(best.sec)) + ' depuis ' + best.n
        + (best.base ? ', flotte venue à vide de ' + best.base : ''),
      titre: `${charge} depuis ${best.n} : ${flotte}, ${hms(best.sec)} de vol${vide}`,
      // pour un lot de défense, la charge est déjà dite au-dessus : le bouton reste court
      bouton: best.mission === 4 ? '→ Envoyer ' + flotte + ' à ' + best.n + ', à vide'
        : '→ Livrer ' + (lot ? '' : chargeCourte + ' ') + '· ' + flotte,
      href: fleetHref({ ...best, charge: miss, prio: chantier, lot }),
      mission: best.mission,
      envoi: { charge: miss, carbu: best.lc * best.f[0] + best.sc * best.f[1] }
    };
  }
  const flotteTxt = b => [b.lc ? b.lc + ' GT' : '', b.sc ? b.sc + ' PT' : ''].filter(Boolean).join(' + ');
  const chargeTxt = (v, f) => v.map((m, j) => m > 0 ? f(m) + ' ' + RES_NOMS[j] : '').filter(Boolean).join(', ');

  /* La flotte qu'une planète donneuse emploie pour porter `charge`, et la
     durée du vol, ou null quand ses transporteurs ou son deutérium n'y
     suffisent pas.
     Le plein voyage dans la soute : chaque vaisseau emporte sa soute moins
     son carburant. Compter la soute brute donnait juste assez de
     transporteurs pour la charge, et le jeu rognait les ressources du
     formulaire de ce qu'il fallait pour voler. Un panneau plus ancien ne
     publie pas le plein : on compte alors comme avant. */
  function flotteDe(s, charge) {
    const sum = charge.reduce((a, b) => a + b, 0);
    const f = Array.isArray(s.f) ? s.f.map(x => Math.max(0, +x || 0)) : [0, 0];
    const net = [cargo[0] - f[0], cargo[1] - f[1]];
    const lc = net[0] > 0 ? Math.min(s.lc, Math.ceil(sum / net[0])) : 0;
    const reste = sum - lc * Math.max(0, net[0]);
    const sc = reste > 0 && net[1] > 0 ? Math.min(s.sc, Math.ceil(reste / net[1])) : 0;
    if (lc * Math.max(0, net[0]) + sc * Math.max(0, net[1]) < sum) { if (livNote === 'stock') livNote = 'soute trop petite'; return null; }
    // et ce plein se paie sur le deutérium de la planète qui donne
    if (charge[2] + lc * f[0] + sc * f[1] > s.st[2]) { if (livNote === 'stock') livNote = 'pas de quoi faire le plein'; return null; }
    // Le vol dure celui du plus lent : un seul grand transporteur dans le
    // lot et toute la flotte avance à son rythme. Et quand les vaisseaux ne
    // sont pas encore sur la planète qui donne, l'aller à vide compte aussi.
    const leg = t => Math.max(lc ? t[0] : 0, sc ? t[1] : 0);
    return { lc, sc, sec: leg(s.sec) + leg(s.out || [0, 0]), net, f };
  }

  /* ENH-275 — un lot de défense coûte souvent plus que ce qu'une seule
     planète a en stock : 780 lanceurs, c'est 1,5 million de métal. Quand
     personne ne couvre seul, on partage entre les planètes qui ont leurs
     transporteurs à quai, la plus proche d'abord : chacune donne ce qu'elle a
     et ce que sa flotte porte. Une flotte qui doit d'abord voler à vide est
     laissée de côté : la même flotte de base servirait deux fois.
     @returns {object} comme delivery, avec `parts` : un lien par planète */
  function partage(miss, worst, d, chantier, lot) {
    const reste = miss.slice();
    const parts = [];
    /* Ce qu'une planète peut donner de ce qui reste : son stock, moins le
       plein de toute sa flotte (il reste au sol), borné par sa soute. */
    const partDe = s => {
      const fl0 = flotteDe({ ...s, st: [Infinity, Infinity, Infinity] }, [0, 0, 0]);
      if (!fl0) return null;
      const cap = s.lc * Math.max(0, fl0.net[0]) + s.sc * Math.max(0, fl0.net[1]);
      let part = reste.map((r, j) => Math.max(0, Math.min(r, Math.floor(+s.st[j] || 0))));
      const plein = s.lc * fl0.f[0] + s.sc * fl0.f[1];
      part[2] = Math.max(0, Math.min(part[2], Math.floor(s.st[2] - plein)));
      const tot = part.reduce((a, b) => a + b, 0);
      if (tot > cap) part = part.map(x => Math.floor(x * cap / tot));
      return part;
    };
    /* Le moins de planètes possible : à chaque tour, celle qui donne le plus
       de ce qui reste, la plus rapide à égalité. Prendre la plus proche
       d'abord donnait sept planètes à la même distance, et sept boutons qui
       ne tenaient plus dans l'encart (constaté par Wilfried le 2026-12-01). */
    let libres = d.filter(s => !s.base && s.mission === 3 && (s.lc || s.sc));
    while (libres.length && reste.some(x => x > 0)) {
      let mieux = null;
      for (const s of libres) {
        const part = partDe(s);
        if (!part) continue;
        const v = part.reduce((a, b) => a + b, 0);
        if (v <= 0) continue;
        const fl = flotteDe(s, part);
        if (!fl) continue;
        if (!mieux || v > mieux.v || (v === mieux.v && fl.sec < mieux.fl.sec)) mieux = { s, part, fl, v };
      }
      if (!mieux) break;
      libres = libres.filter(x => x !== mieux.s);
      mieux.part.forEach((x, j) => { reste[j] -= x; });
      const s = mieux.s;
      parts.push({ ...mieux.fl, n: s.n, cp: s.cp, vers: s.vers, mission: 3, t: s.t, charge: mieux.part });
    }
    if (!parts.length) return MUET;
    const sec = Math.max(...parts.map(p => p.sec));
    // au-delà de deux, les noms sont sur les boutons : la phrase les compte
    const noms = parts.length > 2 ? parts.length + ' planètes' : parts.map(p => p.n).join(' + ');
    const manque = reste.map(x => Math.max(0, x));
    const complet = manque.every(x => x <= 0);
    livNote = (complet ? '' : 'en partie ') + hms(sec) + ' · ' + parts.length + ' planètes';
    return {
      txt: complet
        ? (sec >= worst ? 'livraison plus lente que ta production : ' + hms(sec) : 'ou livré en ' + hms(sec)) + ' depuis ' + noms
        : 'livrable en partie depuis ' + noms + ' (il manquerait encore ' + chargeTxt(manque, court) + ')',
      titre: parts.map(p => `${chargeTxt(p.charge, qte)} depuis ${p.n} : ${flotteTxt(p)}, ${hms(p.sec)} de vol`).join('\n'),
      bouton: '', href: '', mission: 3,
      envoi: { charge: miss.map((m, j) => m - manque[j]), carbu: parts.reduce((a, p) => a + p.lc * p.f[0] + p.sc * p.f[1], 0) },
      parts: parts.map(p => ({
        /* Le nom seul : sept planètes doivent tenir sur une ligne du panneau
           (constaté par Wilfried le 2026-12-01, sept boutons sur trois lignes
           cachaient Construire). La flotte et la charge sont au survol. */
        bouton: p.n,
        titre: `Livrer ${chargeTxt(p.charge, qte)} depuis ${p.n} : ${flotteTxt(p)}, ${hms(p.sec)} de vol`,
        // chaque part emporte le chantier : la page Flotte de la première ouverte le pose, les suivantes n'y changent rien (`monte`)
        href: fleetHref({ ...p, base: null, prio: chantier, lot })
      }))
    };
  }

  /* ENH-341 — une livraison sous le plancher des convois : le panneau ne la
     proposerait pas, la page la laisse faire mais le dit. Le carburant d'un
     petit envoi est faible ; c'est l'emplacement de flotte et l'attention
     du joueur qu'il prend pour presque rien.
     @returns {string} vide quand l'envoi vaut le vol */
  function avisConvoi(envoi) {
    if (!envoi || !convoi || !Array.isArray(convoi.ratio)) return '';
    const r = convoi.ratio, c = envoi.charge || [0, 0, 0];
    const v = c[0] + c[1] * r[0] / r[1] + c[2] * r[0] / r[2];
    if (!(v > 0)) return '';
    if (v < +convoi.min) return `Petit envoi : ${court(v)} éq. métal, sous ton minimum de convoi (${court(+convoi.min)})`;
    if (envoi.carbu > +convoi.carburant * v) return `Vol coûteux : ${qte(envoi.carbu)} deutérium, plus de ${Math.round(convoi.carburant * 100)} % de la charge`;
    return '';
  }

  /* ENH-275 — le lot que le modèle de défense demande encore pour la case
     ouverte : publié par le panneau (`defLot`), qui seul connaît le modèle,
     ce qui est au sol et ce qui est en file.
     @returns {{n:number, cible:number, au:number, nom:string}|null} */
  function lotDefense(det) {
    if (pageCourante() !== 'defenses') return null;
    const l = defLot[meta('planet-id')];
    const c = l && l.cases && l.cases[String((det && det.dataset.technologyId) || '')];
    return c && +c.n > 0 ? { n: +c.n, cible: +c.cible || 0, au: +c.au || 0, nom: String(l.nom || '') } : null;
  }

  /* Sous le coût d'un détail, le temps qu'il reste à attendre. Le jeu colore
     en rouge ce qui manque mais ne dit pas combien de temps ; le panneau,
     lui, connaît le débit de chaque planète. */
  function paintEta() {
    const det = document.getElementById('technologydetails');
    if (!det) return;
    const costs = det.querySelector('.costs');
    const vieux = det.querySelector('.copilote-eta');
    if (!costs) { if (vieux) vieux.remove(); return; }
    const r = rates[meta('planet-id')];
    const have = [rawRes('metal'), rawRes('crystal'), rawRes('deuterium')];
    /* ENH-275 : le jeu donne le coût d'une seule défense ; le modèle sait
       combien il en manque. L'encart parle alors du lot entier. */
    const lot = lotDefense(det);
    const fois = lot ? lot.n : 1;
    const miss = [0, 0, 0], prix = [0, 0, 0];
    let worst = 0;
    det.querySelectorAll('.costs li.resource[data-value]').forEach(li => {
      const j = lfRes(li.className);
      if (j < 0) return;
      prix[j] = (+li.dataset.value || 0) * fois;
      if (have[j] == null) return;
      miss[j] = Math.max(0, prix[j] - have[j]);
      const eta = etaSecs(miss[j], r ? r[j] : 0);
      if (eta > worst) worst = eta;
    });
    const eta = !r || worst <= 0 ? (lot && miss.every(x => x <= 0) ? 'Lot payable maintenant' : '')
      : isFinite(worst) ? 'Payable dans ' + hms(worst)
      : 'Hors de portée au rythme actuel de cette planète';
    /* Sur trois lignes, l'encart débordait sur le champ Nombre du jeu
       (constaté par Wilfried le 2026-11-30) : le nom du modèle passe au survol. */
    const modele = lot ? `${qte(lot.n)} à construire pour ${qte(lot.cible)} · ${chargeTxt(prix, court) || 'gratuit'}` : '';
    // le lot voyage avec sa livraison (ENH-311) : la planète, la case, le nombre
    const pour = lot ? { gid: String(meta('planet-id') || ''), tech: String((det.dataset && det.dataset.technologyId) || ''), n: lot.n } : null;
    /* Un bâtiment que personne ne paie seul se fait livrer par plusieurs
       planètes, sur une lune comme sur une planète : le deutérium manque
       souvent là où le métal abonde (Usine de nanites 1 → 2, constaté par
       Wilfried le 2026-12-08 : l'encart se taisait). ENH-315 : jamais un lot
       de défense, qui ne se finit que d'une seule planète. */
    const liv = delivery(miss, worst, lot ? null : chantierLivre(det), !lot, pour);
    if (!eta && !liv.txt && !modele) { if (vieux) vieux.remove(); return; }
    // Au-dessus de la boîte de coût, pas dedans : cette boîte a sa hauteur et
    // rognait la ligne sans rien laisser voir. Ici elle tombe dans le vide au
    // milieu du panneau de détail.
    /* Un lot de défense dit plus de choses que la place libre près du coût.
       Le jeu place tout son panneau en absolu (relevé le 2026-11-30 :
       `.content` porte la saisie à 51 px, le coût et Construire à 130 px,
       `.description` occupe le pied du panneau et n'y écrit qu'une ou deux
       lignes). Posé sous la saisie, l'encart cachait Construire dès que les
       boutons prenaient deux lignes (constaté par Wilfried le 2026-12-01) :
       il se cale donc en bas du panneau, sur le vide de la description, et
       grandit vers le haut. */
    const pied = !!lot;
    const host = pied ? det : costs.parentNode || costs;
    const avant = pied ? null : costs;
    // Tout se refait ensemble, d'un encart neuf : un morceau réécrit seul
    // laisserait l'encart dire deux choses à la fois.
    const avis = liv.txt ? avisConvoi(liv.envoi) : '';
    const cle = [modele, eta, avis, liv.txt, liv.titre, liv.bouton, liv.href, (liv.parts || []).map(x => x.href).join(' ')].join('|');
    if (!vieux || vieux.dataset.cle !== cle) {
      const el = host.insertBefore(document.createElement('div'), vieux && vieux.parentNode === host && !!vieux.dataset.pied === pied ? vieux : avant);
      if (vieux) vieux.remove();
      el.className = 'copilote-eta';
      el.dataset.cle = cle;
      const morceau = (cls, txt, titre) => {
        if (!txt) return;
        const sp = el.appendChild(document.createElement('span'));
        sp.className = cls;
        sp.textContent = txt;
        if (titre) sp.title = titre;
      };
      // le lot que le modèle demande se dit avant ce qu'il coûte d'attendre
      morceau('cp-eta-modele', modele, lot ? `Modèle ${lot.nom} : ${qte(lot.au)} au sol ou en file, ${qte(lot.cible)} visés` : '');
      if (lot) el.dataset.lot = '1';
      if (pied) el.dataset.pied = '1';
      // L'attente se dit d'abord, la livraison la suit : c'est l'autre façon
      // d'avoir la même chose, pas une seconde nouvelle.
      morceau('cp-eta-quand', eta);
      // seule, la livraison n'est plus « l'autre façon » : elle se dit à plat
      morceau('cp-eta-liv', eta ? liv.txt : liv.txt.replace(/^ou l/, 'L').replace(/^l/, 'L'), liv.titre);
      morceau('cp-eta-avis', avis, 'Le Copilote ne propose pas de convoi sous ce plancher (Réglages). Tu peux livrer quand même.');
      // un bouton par planète quand la livraison se partage (ENH-275), après une seule étiquette
      if (liv.parts) morceau('cp-eta-depuis', '→ Livrer depuis');
      for (const b of liv.parts || (liv.href ? [liv] : [])) {
        if (!b.href) continue;
        const a = document.createElement('a');
        a.className = liv.parts ? 'copilote-go cp-part' : 'copilote-go';
        a.href = b.href;
        a.textContent = b.bouton;
        a.title = b.titre;
        el.appendChild(a);
      }
    }
  }

  /* La tournée : la même tuile sur les autres planètes. Monter un bâtiment sur
     tout un empire est une corvée de navigation, pas de décision — et le jeu
     accepte `openTech` dans ses URL, comme le montrent ses propres encadrés de
     production. Un lien peut donc ouvrir la bonne page, la bonne planète et la
     bonne tuile d'un coup : il reste deux clics par planète, la pastille puis
     « Améliorer ». Rien n'est cliqué ni écrit dans la page, comme partout
     ailleurs : la barre pose des liens, le joueur décide. */

  /* La tuile cliquée à la main : c'est la première planète d'une tournée, celle
     où le joueur décide ce qu'il fait le tour. Le jeu ne recharge rien en
     ouvrant une tuile, donc l'URL ne le dit pas — seul le clic le dit. */
  /* Ce que dit une tuile du jeu : son numéro, son nom, son niveau ou son nombre.
     Le clic droit la relit au moment du geste, la peau à chaque dessin : une
     seule lecture, pour que les deux disent la même chose. */
  function lireTuile(li, want) {
    const id = +li.dataset.technology;
    /* Une case se compte ou se monte : un satellite et une foreuse ont un
       nombre, une mine a un niveau. Le jeu les écrit dans deux balises. */
    const niveau = li.querySelector('.level[data-value]');
    const compte = niveau ? null : li.querySelector('.amount[data-value]');
    const niv = niveau || compte;
    /* Le nom vient du jeu d'abord : il le met dans l'étiquette de sa case,
       dans la langue du joueur, et il nomme ce que notre table ignore —
       les formes de vie en ont des dizaines. Notre table ne sert que de
       secours. Le jeu écrit « Mine de métal (niveau 14) » : le niveau est
       déjà dans la carte, on ne le redit pas. */
    const dit = clean(String(li.getAttribute('aria-label') || '').split('(')[0]);
    /* Le jeu marque la case en chantier, et y met le niveau visé : c'est
       là que se lit ce qui monte, et jusqu'où. */
    const actif = li.dataset.status === 'active';
    const vise = clean((li.querySelector('.targetlevel') || {}).textContent);
    return { id, nom: dit || OG_NAMES[id] || ('Tech ' + id), compte: !!compte, actif, vise,
      niv: niv ? +niv.dataset.value || 0 : null, cible: want[id], li };
  }

  /* Ce que dit une tuile de cette planète, et d'où ça vient : { id: { lvl, src } }.
     Trois sources, la cause avant l'effet : ta demande pas encore reprise par le
     panneau (`attente`), ta priorité (`prio`), puis ce que le plan vise
     (`hints`) — la priorité est la raison, la cible du plan n'en est que la suite.
     Une demande à 0 est un retrait : `prioVisee` rend alors null et la tuile
     retombe sur le plan. Une seule union pour la tuile du jeu et pour la carte. */
  function marques(gid) {
    const m = {};
    const v = viseDuLien();
    const ids = new Set([...Object.keys(hints[gid] || {}), ...Object.keys(prio[gid] || {}),
      ...(Array.isArray(asks) ? asks : []).filter(x => x && String(x.gid) === String(gid)).map(x => String(x.tech))
      // la valeur vient du stockage et entre dans un sélecteur : un entier, ou rien
      .filter(id => /^\d+$/.test(id))]);
    for (const id of ids) {
      const v = prioVisee(gid, id, asks);
      if (v != null) m[id] = { lvl: v, src: demandeDe(asks, gid, id) ? 'attente' : 'prio' };
      else if ((hints[gid] || {})[id] !== undefined) m[id] = { lvl: hints[gid][id], src: 'plan' };
    }
    /* ENH-236 : la tuile d'un lien Ressources en trop, quand rien d'autre ne
       la marque : le bâtiment conseillé n'est pas toujours dans le plan du
       moment, et le joueur doit le retrouver d'un coup d'œil. */
    if (v && String(gid) === String(meta('planet-id')) && !m[v.id]) m[v.id] = { lvl: v.lvl, src: 'plan' };
    return m;
  }
  /** La tuile et le niveau visé que porte un lien Ressources en trop (ENH-236), ou null : { id, lvl }. */
  function viseDuLien() {
    const q = new URLSearchParams(location.search);
    const id = q.get('openTech') || '', lvl = q.get('cpvise') || '', cp = q.get('cp');
    // l'identifiant entre dans un sélecteur et le niveau dans le texte : des entiers, ou rien
    if (!/^\d+$/.test(id) || !/^\d{1,3}$/.test(lvl) || !(+lvl > 0)) return null;
    if (cp != null && String(cp) !== String(meta('planet-id'))) return null;
    return { id, lvl: +lvl };
  }
  const MARQUE = {
    plan: { cls: '', titre: n => 'Copilote : monter au niveau ' + n },
    prio: { cls: ' cp-tag-prio', titre: n => 'Ta priorité : monter au niveau ' + n + '. Clic droit pour la changer.' },
    attente: { cls: ' cp-tag-attente', titre: n => 'Ta priorité : niveau ' + n + ', pas encore confirmée par le panneau. Clic droit pour la changer.' }
  };

  /* ENH-214 : ce que les cartes de chantier demandent ici, { case: quantité }.
     La clé entre dans un sélecteur et la valeur dans le texte : un entier, ou rien. */
  function aCommander(gid) {
    const m = {};
    /* ENH-228 : la case du lien suivi passe devant le plan : c'est la carte
       que le joueur vient de cliquer. */
    const l = commandeDuLien();
    if (l && String(gid) === String(meta('planet-id'))) m[l.id] = l.n;
    for (const [id, n] of Object.entries(commande[gid] || {})) {
      if (/^\d+$/.test(id) && Number.isInteger(n) && n > 0 && !(id in m)) m[id] = n;
    }
    return m;
  }
  const MARQUE_COMMANDE = n => 'Copilote : en construire ' + n + ' de plus (quantité à saisir dans le jeu)';

  let tuileVue = '';

  /* Sans tuile ouverte, la tournée part de ce que le copilote conseille ici :
     il entoure déjà une tuile sur chaque planète. La barre est donc là dès
     l'arrivée sur la page, et elle dit « voilà ce que je conseille ici, et
     voilà où ça en est ailleurs ». Un conseil qui n'est pas sur la page
     ouverte ne compte pas : son lien ne mènerait nulle part. */
  function tuileConseillee() {
    const want = hints[meta('planet-id')] || {};
    return Object.keys(want).find(id =>
      /^\d+$/.test(id) && document.querySelector('li.technology[data-technology="' + id + '"]')) || '';
  }

  /** La tuile dont le joueur fait le tour, ou '' quand il n'y en a aucune.
      Un clic passe devant l'`openTech` de l'arrivée : il est plus récent, et
      c'est bien la tuile que le joueur regarde. Le conseil vient en dernier :
      c'est un défaut, pas un choix du joueur. */
  function tuileEnMain() {
    const t = tuileVue || new URLSearchParams(location.search).get('openTech') || tuileConseillee();
    return /^\d+$/.test(String(t || '')) ? String(t) : '';
  }

  /** Les pastilles de la tournée, ou [] quand il n'y a pas de tournée à faire. */
  function pastilles() {
    const tuile = tuileEnMain();
    const gids = Object.keys(tour).filter(g => /^\d+$/.test(g) && tour[g] && tour[g].n);
    /* Deux planètes au moins doivent connaître le niveau de cette tuile. C'est
       ce seuil qui écarte les recherches — une seule file pour tout l'empire —
       et les vaisseaux, dont aucune planète ne porte de niveau, sans avoir à
       tenir la liste des pages interdites. */
    const connus = gids.filter(g => (tour[g].b || {})[tuile] != null);
    const comp = pageCourante();
    if (!tuile || connus.length < 2 || PAGES_COPILOTE.indexOf(comp) < 0) return [];
    const ici = meta('planet-id');
    const maintenant = Date.now();
    const pins = gids.map(g => {
      const e = tour[g], lvl = (e.b || {})[tuile];
      /* Ce qui empêche de lancer là-bas, pour n'ouvrir aucune planète pour
         rien : une file encore prise, ou un stock qui ne paie pas. Les deux
         grisent la pastille sans fermer le lien — c'est un état, pas une
         interdiction, et le joueur a le droit d'aller voir. */
      // Les cases de forme de vie ont deux files, construire et chercher : lire
      // l'une pour l'autre annonce libre une planète occupée.
      /* Le labo dépend d'une file qui n'est pas celle de sa planète : tant
         qu'une recherche tourne — une seule pour tout l'empire — le jeu refuse
         de le monter, où qu'il soit. La planète a beau être libre, la tuile ne
         part pas, et l'annoncer prête envoyait le joueur se heurter au jeu. */
      /* ISS-367 : un bâtiment de forme de vie qui monte tient aussi Robots et
         Nanites, alors que la file des bâtiments de la planète est vide. */
      const usine = OG_BUILD[tuile] === 'robot' || OG_BUILD[tuile] === 'nanite';
      const fin = Math.max((+tuile >= 11000 ? (lfQueue(tuile) === 'lfresearch' ? e.lfr : e.lfq) : e.bq) || 0,
        OG_BUILD[tuile] === 'lab' ? rq : 0, usine ? +e.lfb || 0 : 0);
      const c = (e.cost || {})[tuile];
      /* Le stock part du panneau, qui ne republie que toutes les trente
         secondes et seulement ouvert sur Aujourd'hui : gelé, il grise une
         planète qui paie depuis une heure. On l'avance avec le débit, déjà
         publié par planète.
         ponytail: avance linéaire, sans plafond de hangar — à borner si une
         pastille se met à promettre ce que le hangar ne peut pas garder. */
      const heures = Math.max(0, (maintenant - (e.at || maintenant)) / 3600000);
      const debit = rates[g] || [];
      const st = (Array.isArray(e.st) ? e.st : []).map((x, i) => x + (debit[i] || 0) * heures);
      /* Trois états, et rien d'autre : prête, file occupée, à payer. Le mot
         qui les nomme est passé au groupe — la pastille ne garde que le
         chiffre, sous peine de dire deux fois « file ». */
      let etat = '', note = '', delai = 0;
      // Un temps restant ne se lit jamais pour un autre : « jusqu'à 18:17 » se
      // lit aujourd'hui, même quand la file finit demain.
      // Ce qui tient la tuile se nomme quand ce n'est pas la file de la
      // planète : « file occupée » sur un labo libre ne s'explique pas tout seul.
      if (fin > maintenant) { etat = 'file'; delai = (fin - maintenant) / 1000;
        note = (fin === rq && OG_BUILD[tuile] === 'lab' ? 'recherche '
          : +tuile >= 11000 && lfQueue(tuile) !== 'lfresearch' && e.lfn && fin === e.lfn ? 'nanites '
          : usine && e.lfb && fin === e.lfb && fin !== e.bq ? 'forme de vie ' : '') + bref(delai); }
      else if (Array.isArray(c)) {
        // La plus grosse ressource manquante suffit à nommer ce qui bloque ;
        // le délai, lui, est celui de la dernière à tomber.
        let pire = 0, j = -1, eta = 0;
        c.forEach((x, i) => {
          const m = x - (st[i] || 0);
          if (m > pire) { pire = m; j = i; }
          const e = etaSecs(m, debit[i] || 0);
          if (e > eta) eta = e;
        });
        // Un prix que le panneau ne connaît pas ne fait manquer personne.
        if (j >= 0) {
          etat = 'payer'; delai = eta;
          note = 'manque ' + court(pire) + ' ' + RES_NOMS[j] + ' · '
            + (isFinite(eta) ? 'dans ' + bref(eta) : 'hors de portée');
        }
      }
      /* ISS-209 : le Terraformeur demande une énergie que la production doit
         couvrir. Elle ne s'accumule pas avec le temps : attendre n'y fait
         rien, il faut une centrale. Le stock a beau payer, le jeu refuse. */
      // ISS-226 : le jeu compare à la production d'énergie, pas au bilan.
      const ce = +((e.ce || {})[tuile]) || 0, manqueE = etat !== 'file' && ce > 0 && typeof e.ep === 'number' ? ce - e.ep : 0;
      if (manqueE > 0) {
        etat = 'payer'; delai = Infinity;
        note = 'manque ' + court(manqueE) + ' énergie' + (note ? ' · ' + note : '');
      }
      // Un niveau inconnu se dit : écrire 0 enverrait monter ce qui est déjà là.
      const base = e.n + ' · ' + (lvl == null ? '→' : lvl + ' → ' + (lvl + 1));
      /* La puce ne garde que l'attente, le reste passe dans l'infobulle : huit
         planètes qui disaient chacune « manque 611K cristal · dans 14h »
         prenaient trois lignes de pastilles, et la couleur dit déjà pourquoi
         on attend. Le détail reste à un survol. */
      const attente = !etat ? '' : manqueE > 0 ? 'énergie' : isFinite(delai) ? bref(delai) : 'hors portée';
      return { g, ici: g === ici, gris: !!etat, etat, note, delai, nom: e.n,
        txt: base + (attente ? ' · ' + attente : ''),
        titre: base + (note ? ' · ' + note : ''),
        href: g === ici ? '' : location.pathname + '?page=ingame&component=' + encodeURIComponent(comp)
          + '&cp=' + g + '&openTech=' + tuile };
    });
    /* Demande de Wilfried (2026-12-01) : la rangée suit la liste des planètes
       du jeu, la première planète en tête. Les clés de `tour` sont des gid,
       que JavaScript range par valeur numérique : ni l'ordre du jeu, ni celui
       du panneau. La liste se relit dans la page, seule à faire foi. Une
       planète qu'elle ne nomme pas vient après, sans bouger les autres. */
    const ordre = ordrePlanetes();
    const rang = g => { const i = ordre.indexOf(g); return i < 0 ? ordre.length : i; };
    return pins.sort((a, b) => rang(a.g) - rang(b.g));
  }
  /** Les gid des planètes, dans l'ordre où la liste du jeu s'affiche (colonne de droite). */
  function ordrePlanetes() {
    const ids = [...document.querySelectorAll(SEL_PLANETES)].map(sp => (sp.id || '').replace('planet-', '')).filter(Boolean);
    // ENH-353 : la liste rangée à l'affichage, la rangée suit la même
    const r = ordrePl && ordrePl.rang;
    return r ? ids.sort((a, b) => (r[a] ?? ids.length) - (r[b] ?? ids.length)) : ids;
  }

  /* ENH-353 : la liste des planètes rangée par éloignement ou par ressource,
     et un carré de spécialité devant chaque nom. Affichage seulement : un
     `order` CSS sur chaque tuile, la liste en flex. Le DOM du jeu ne bouge
     pas — le relevé (`snapshot`) lit toujours l'ordre du jeu, et une tuile
     déplacée garderait ses liens mais perdrait sa place au rechargement.
     Le carré se pose dans le nom, vide de texte : le nom relu reste le même.
     Option coupée, la page reçoit null et retire ce qu'elle avait posé. */
  /* ENH-359 : rangées par ressource, les planètes d'un même groupe se
     suivent à l'écran sans se suivre dans la page. Pas d'enveloppe possible
     sans déplacer les tuiles du jeu : chaque tuile du groupe porte ses
     bords, et la première et la dernière ferment le cadre. Le nom de la
     ressource, choisi par Wilfried (cadre titré), est un ::before de la
     première : aucun nœud de plus dans la page. */
  function poseCadres(rang, grp) {
    const tuiles = [...document.querySelectorAll(SEL_PLANETES)].map(sp => ({ sp, g: (sp.id || '').replace('planet-', '') }));
    const voulu = new Map(tuiles.map(x => [x.sp, []]));
    if (rang && grp) {
      const vues = tuiles.filter(x => rang[x.g] != null && grp[x.g]).sort((a, b) => rang[a.g] - rang[b.g]);
      vues.forEach((x, i) => {
        const k = grp[x.g], l = voulu.get(x.sp);
        l.push('cp-grp', 'cp-grp-' + k);
        if (!i || grp[vues[i - 1].g] !== k) l.push('cp-grp-debut');
        if (i === vues.length - 1 || grp[vues[i + 1].g] !== k) l.push('cp-grp-fin');
      });
    }
    for (const [sp, l] of voulu) {
      const avant = sp.className.split(' ').filter(c => c.startsWith('cp-grp'));
      // n'écrire que ce qui change : la page observe ses mutations et redessine
      if (avant.join(' ') === l.join(' ')) continue;
      for (const c of avant) sp.classList.remove(c);
      for (const c of l) sp.classList.add(c);
    }
  }

  /* ENH-365 : la planète ouverte se voyait mal — le jeu ne fait que verdir
     son nom. Sa tuile porte un fond, une barre et un contour (maquette A de
     Wilfried). Sur une lune, c'est la tuile de sa planète : la lune y est
     accrochée. Une classe seulement, retirée quand le réglage est coupé. */
  function poseIci() {
    const id = meta('planet-id');
    const tuiles = [...document.querySelectorAll(SEL_PLANETES)];
    const la = !ici || !id ? null : tuiles.find(sp => sp.id === 'planet-' + id)
      || tuiles.find(sp => { const l = luneDeTuile(sp); return l && l.id === String(id); }) || null;
    for (const sp of tuiles) {
      if (sp.classList.contains('cp-ici') !== (sp === la)) sp.classList.toggle('cp-ici', sp === la);
    }
  }

  function poseOrdrePlanetes() {
    const liste = document.getElementById('planetList');
    if (!liste) return;
    const rang = ordrePl && ordrePl.rang, res = ordrePl && ordrePl.res;
    liste.classList.toggle('copilote-ordre', !!rang);
    poseCadres(rang, ordrePl && ordrePl.grp);
    for (const sp of document.querySelectorAll(SEL_PLANETES)) {
      const g = (sp.id || '').replace('planet-', '');
      const n = rang && rang[g] != null ? String(rang[g]) : null;
      // n'écrire que ce qui change : la page observe ses mutations et redessine
      if (n == null) { if (sp.style.order) sp.style.removeProperty('order'); }
      else if (sp.style.order !== n) sp.style.setProperty('order', n);
      const nom = sp.querySelector('.planet-name');
      if (!nom) continue;
      let c = [...nom.children].find(x => x.classList.contains('cp-carre'));
      const k = res && res[g];
      if (!k) { if (c) c.remove(); continue; }
      if (!c) { c = document.createElement('span'); nom.insertBefore(c, nom.firstChild || null); }
      if (c.dataset.res !== k) {
        c.dataset.res = k;
        c.className = 'cp-carre cp-carre-' + k;
        c.title = 'Spécialité : ' + ({ metal: 'métal', crystal: 'cristal', deut: 'deutérium' })[k];
      }
    }
  }
  /* Le nom de la tuile dont on fait le tour, tel que le jeu l'écrit. Le titre
     « la même tuile ailleurs » demandait au joueur de se souvenir de ce qu'il
     avait ouvert ; la tuile est là, sous les yeux, il n'y a qu'à la lire. */
  function nomTuileEnMain() {
    const t = tuileEnMain();
    if (!t) return '';
    const li = document.querySelector('li.technology[data-technology="' + t + '"]');
    return (li ? lireTuile(li, {}).nom : OG_NAMES[t]) || '';
  }

  /** Le titre de la zone : la tuile, combien partent tout de suite, et quand
      revenir — une seule ligne, au lieu d'un titre et d'un pied séparés. */
  function titreTour(pins) {
    const nom = nomTuileEnMain(), prets = pins.filter(p => !p.etat).length;
    const r = resumeTour(pins);
    return (nom ? nom + ' ailleurs' : 'la même tuile ailleurs') + ' · '
      + (prets ? prets + ' prête' + (prets > 1 ? 's' : '') : 'aucune prête') + ' sur ' + pins.length
      + (r ? ' · ' + r : '');
  }

  /** Ce qui reste à attendre, en une ligne — ou '' quand tout est lançable. */
  function resumeTour(pins) {
    const bloques = pins.filter(p => p.etat);
    if (!bloques.length) return '';
    const finis = bloques.filter(p => isFinite(p.delai));
    const hors = bloques.length - finis.length;
    const bouts = [];
    if (finis.length) {
      const tot = finis.reduce((a, b) => (b.delai < a.delai ? b : a));
      bouts.push('prochaine libre dans ' + bref(tot.delai) + ' sur ' + tot.nom);
      if (finis.length > 1) bouts.push('tout le tour dans ' + bref(Math.max(...finis.map(p => p.delai))));
    }
    if (hors) bouts.push(hors + ' hors de portée');
    return bouts.join(' · ');
  }

  /* Une rangée de puces dans l'ordre des planètes du jeu (`pastilles`) : la
     couleur de la puce dit l'état, et le titre dit quand revenir. */
  function itemsTour(pins) {
    return pins
      .map(p => ({ txt: p.txt, href: p.href || '', titre: p.titre,
        cls: 'copilote-pin' + (p.ici ? ' copilote-ici' : '') + (p.gris ? ' copilote-gris' : '')
          + (p.etat === 'file' ? ' cp-file' : ' cp-' + (p.etat || 'prete')) }));
  }

   /* Une seule bande, et ce qu'elle porte dépend de la page. Le panneau est
     déjà à côté du joueur : lui répéter ses minuteurs et ses alertes en bas de
     page ne lui apprend rien. Ce que le panneau ne peut pas dire, c'est ce qui
     se fait ici — les actions du plan et les missions du jour qui se lancent
     sur la page ouverte, et la tournée de la tuile en main.
     Elle se pose au-dessus des tuiles quand la page en a, et en bas de la
     colonne sinon : une bande à la fois, là où les yeux sont. */
  /* La bande que ce script a posée, et aucune autre : on ne la retrouve pas par
     sa classe. Une page d'alliance affiche du contenu écrit par d'autres
     joueurs, et réécrire — ou retirer — un élément de la page parce qu'il porte
     le même nom que le nôtre serait à la fois faux et grossier. */
  let laBande = null, poses = 0, bandeErr = '';

  function peintBande() {
    const comp = pageCourante();
    if (PAGES_COPILOTE.indexOf(comp) < 0) {
      if (laBande) { laBande.remove(); laBande = null; }
      return;
    }
    const pins = pastilles();
    /* Une seule place, sur toutes les pages : sous l'illustration, au-dessus des
       cases. Le jeu range une page à cases ainsi — le titre, l'illustration et
       son panneau de détail (`#technologydetails_wrapper`), puis les cases
       (`#technologies`) — et se poser devant ce dernier bloc met la bande là
       où le regard descend, sans jamais entrer dans une liste de cases : la
       page Recherche en range quatre côte à côte, et s'y glisser la cassait.
       Les pages sans cases — Galaxie, Flotte — la prennent en tête de leur
       contenu. */
    const racine = document.querySelector('#middle .maincontent') || document.getElementById('middle');
    /* Le bloc des cases se déduit d'une vraie case, jamais d'un identifiant
       cherché dans la page : une page d'alliance affiche du balisage écrit par
       d'autres joueurs, et il vit dans ce même contenu. Un nom ne prouve rien,
       une tuile du jeu si. */
    const premiere = document.querySelector('li.technology[data-technology]');
    const cases = premiere && premiere.closest && premiere.closest('#technologies');
    const hote = (cases && cases.parentNode) || racine;
    const vieille = laBande && laBande.parentNode === hote ? laBande : null;
    if (!hote || !pins.length) {
      if (vieille) vieille.remove();
      laBande = null;
      return;
    }
    /* Ce que le plan veut faire sur cette page n'a plus sa zone : le panneau le
       liste déjà dans Maintenant, et la tuile conseillée est entourée sur la
       page. Le répéter doublait la hauteur de la bande sans rien apprendre au
       joueur. Reste ce que lui seul ne voit pas : la même tuile ailleurs. */
    const voulu = [];
    if (pins.length) voulu.push(['tour', titreTour(pins), itemsTour(pins)]);
    /* Les manques et les délais bougent sans arrêt. Démolir la bande à chaque
       chiffre la ferait clignoter sous les yeux du joueur : tant que la forme
       ne change pas — mêmes zones, mêmes liens — on réécrit les textes en
       place, et on ne repose la bande que lorsqu'elle change vraiment. */
    const forme = JSON.stringify(voulu.map(([n, , l]) => [n, l.map(x => x.href)]));
    const cle = JSON.stringify(voulu);
    if (vieille && vieille.dataset.cle === cle) return;
    // même forme : on réécrit en place, à condition que la bande soit bien celle
    // qu'on croit — sinon on la repose plutôt que d'écrire à l'aveugle
    if (vieille && vieille.dataset.forme === forme
        && voulu.every(([, , l], i) => vieille.children[i] && vieille.children[i].children.length === l.length)) {
      vieille.dataset.cle = cle;
      voulu.forEach(([, , l], i) => {
        const z = vieille.children[i];
        l.forEach((x, j) => {
          const n = z.children[j];
          n.textContent = x.txt;
          n.className = x.cls;
          n.title = x.titre || '';
        });
      });
      return;
    }
    if (vieille) vieille.remove();
    const hud = document.createElement('div');
    hud.className = 'copilote-bande';
    hud.dataset.cle = cle;
    hud.dataset.forme = forme;
    hud.dataset.pose = String(++poses);
    for (const [nom, titre, lignesZone] of voulu) {
      const z = hud.appendChild(document.createElement('div'));
      z.className = 'copilote-zone';
      z.dataset.zone = nom;
      // le titre se dessine en CSS : ce n'est pas une ligne de la zone
      z.dataset.titre = titre;
      for (const x of lignesZone) {
        const n = z.appendChild(document.createElement(x.href ? 'a' : 'div'));
        n.className = x.cls;
        n.textContent = x.txt;
        // le pourquoi tient dans l'infobulle : quatre lignes de raisons
        // rendraient la bande illisible, et elle se lit d'un coup d'œil
        if (x.titre) n.title = x.titre;
        if (x.href) n.href = x.href;
      }
    }
    if (cases && cases.parentNode === hote) hote.insertBefore(hud, cases);
    else if (hote.children[0]) hote.insertBefore(hud, hote.children[0]);
    else hote.appendChild(hud);
    laBande = hud;
  }

  /* ENH-371 : demande de Wilfried (2026-12-04). Une livraison envoyée ne se
     rappelait que dans le panneau ; en jouant, on oubliait pour quel chantier
     on avait fait venir la charge. La page dit donc, sur la planète qui
     reçoit, « Livraison en cours pour … », et la liste des planètes porte un
     camion sur chaque planète qui attend. Tout vient du panneau, déjà en
     phrases ; la page ne fait que retirer ce qui est arrivé. Rien n'est lu
     du jeu, rien n'y est écrit hors de nos nœuds. */
  let livsEl = null, livsErr = '';
  /** Les livraisons encore en vol vers la planète `gid`. */
  const livsDe = (gid, now) => (Array.isArray(livs[gid]) ? livs[gid] : [])
    .filter(l => l && Number.isFinite(+l.arrivee) && +l.arrivee > now);
  /** La phrase d'une livraison : pour quoi, d'où, quoi, quand. */
  function livPhrase(l, now) {
    const charge = (Array.isArray(l.cargo) ? l.cargo : []).map((x, i) => +x > 0 ? court(+x) + ' ' + RES_NOMS[i] : '')
      .filter(Boolean).join(', ');
    return [l.flotte ? 'Flotte en route' : 'Livraison en cours' + (l.pour ? ' pour ' + l.pour : ''), l.de ? 'de ' + l.de : '', l.flotte || charge,
      'arrivée ' + (l.heure || '') + ' (dans ' + bref((+l.arrivee - now) / 1000) + ')'].filter(Boolean).join(' · ');
  }
  function peintLivraisons() {
    const now = Date.now();
    /* Le camion se pose à côté du nom, jamais dedans : le relevé lit le nom
       de la planète dans cette liste. */
    for (const sp of document.querySelectorAll(SEL_PLANETES)) {
      const l = livsDe((sp.id || '').replace('planet-', ''), now);
      let c = [...sp.children].find(x => x.className === 'cp-liv');
      if (!l.length) { if (c) c.remove(); continue; }
      if (!c) { c = sp.appendChild(document.createElement('span')); c.className = 'cp-liv'; }
      const titre = l.map(x => livPhrase(x, now)).join('\n');
      if (c.title !== titre) c.title = titre;
    }
    peintTraits(now);
    // ENH-686 : l'encart rappelle une charge attendue ; une flotte vide n'en porte pas
    const l = livsDe(meta('planet-id'), now).filter(x => !x.flotte);
    const racine = document.querySelector('#middle .maincontent');
    const vieux = livsEl && racine && livsEl.parentNode === racine ? livsEl : null;
    if (!racine || !l.length) { if (livsEl) livsEl.remove(); livsEl = null; return; }
    const lignes = l.map(x => livPhrase(x, now));
    // Ne refaire l'encart que si ce qu'il dit change : la page ne bouge pas pour rien.
    const cle = lignes.join('\n');
    if (vieux && vieux.dataset.cle === cle) return;
    if (livsEl) livsEl.remove();
    const e = livsEl = document.createElement('div');
    e.className = 'copilote-livraisons';
    e.dataset.cle = cle;
    for (const x of lignes) e.appendChild(document.createElement('div')).textContent = x;
    if (racine.children[0]) racine.insertBefore(e, racine.children[0]); else racine.appendChild(e);
  }

  /* ENH-561 : demande de Wilfried (2026-12-13). Le camion seul, sur la tuile
     qui reçoit, ne disait pas si la charge partait ou arrivait. Un trait relie
     donc la tuile qui envoie (un point) à celle qui reçoit (une flèche), le
     camion au milieu, et le camion de la tuile s'efface. Les tuiles se
     mesurent à chaque dessin : l'ordre des planètes et la rangée du haut les
     déplacent. Un trait par paire, chacune son couloir pour ne pas se couvrir. */
  // ce que le trait mord sur les tuiles, et l'écart entre deux couloirs (px)
  const TRAIT_RENTRE = 10, TRAIT_COULOIR = 7;
  function peintTraits(now) {
    const liste = document.getElementById('planetList');
    if (!liste) return;
    const tuiles = [...document.querySelectorAll(SEL_PLANETES)];
    const rang = new Map(tuiles.map((sp, i) => [(sp.id || '').replace('planet-', ''), i]));
    const paires = new Map();
    for (const [a] of rang) {
      for (const l of livsDe(a, now)) {
        const de = String(l.deGid || '');
        if (!rang.has(de) || de === a) continue;
        const k = de + '>' + a;
        if (!paires.has(k)) paires.set(k, { de, a, l: [] });
        paires.get(k).l.push(l);
      }
    }
    // la paire la plus courte au plus près des tuiles : les longues l'enjambent
    const ordre = [...paires.values()].sort((x, y) =>
      Math.abs(rang.get(x.de) - rang.get(x.a)) - Math.abs(rang.get(y.de) - rang.get(y.a)));
    const boite = n => (n && n.getBoundingClientRect ? n.getBoundingClientRect() : null);
    const rl = boite(liste);
    // ENH-568 : une couleur par planète qui reçoit, dans l'ordre de la liste
    const recoit = tuiles.map(sp => (sp.id || '').replace('planet-', '')).filter(g => ordre.some(p => p.a === g));
    const rc = new Map(recoit.map((g, i) => [g, LIV_COULEURS[i % LIV_COULEURS.length]]));
    const vus = new Set();
    ordre.forEach((p, i) => {
      const k = p.de + '>' + p.a;
      vus.add(k);
      const rd = boite(tuiles[rang.get(p.de)]), ra = boite(tuiles[rang.get(p.a)]);
      let geo = null, sens = '', forme = '';
      if (rl && rd && ra) {
        const cy = r => (r.top + r.bottom) / 2 - rl.top, cx = r => (r.left + r.right) / 2 - rl.left;
        const px = v => Math.round(v) + 'px', large = TRAIT_RENTRE + i * TRAIT_COULOIR;
        if (Math.abs(cy(rd) - cy(ra)) >= Math.min(rd.height, ra.height) / 2) {
          forme = 'cp-liv-col'; sens = cy(ra) < cy(rd) ? 'haut' : 'bas';
          geo = { left: px(Math.max(rd.right, ra.right) - rl.left - TRAIT_RENTRE), top: px(Math.min(cy(rd), cy(ra))),
            width: px(large), height: px(Math.abs(cy(rd) - cy(ra))) };
        } else {
          forme = 'cp-liv-rang'; sens = cx(ra) < cx(rd) ? 'gauche' : 'droite';
          geo = { left: px(Math.min(cx(rd), cx(ra))), top: px(Math.max(rd.bottom, ra.bottom) - rl.top - TRAIT_RENTRE),
            width: px(Math.abs(cx(rd) - cx(ra))), height: px(large) };
        }
      }
      const titre = p.l.map(x => livPhrase(x, now)).join('\n');
      const cle = JSON.stringify([geo, sens, titre, rc.get(p.a)]);
      let e = [...liste.children].find(c => c.classList && c.classList.contains('cp-liv-trait')
        && c.dataset.de === p.de && c.dataset.a === p.a);
      // n'écrire que ce qui change : la page observe ses mutations et redessine
      if (e && e.dataset.cle === cle) return;
      if (!e) {
        e = liste.appendChild(document.createElement('div'));
        e.dataset.de = p.de; e.dataset.a = p.a;
        for (const c of ['cp-liv-point', 'cp-liv-pointe', 'cp-liv-camion']) e.appendChild(document.createElement('span')).className = c;
      }
      e.className = ('cp-liv-trait ' + forme + (e.classList.contains('cp-vu') ? ' cp-vu' : '')).trim();
      e.style.setProperty('--cp-rc', rc.get(p.a));
      e.dataset.sens = sens;
      e.dataset.cle = cle;
      for (const [n, v] of Object.entries(geo || {})) e.style.setProperty(n, v);
      e.children[2].title = titre;
    });
    for (const c of [...liste.children]) {
      if (c.classList && c.classList.contains('cp-liv-trait') && !vus.has(c.dataset.de + '>' + c.dataset.a)) c.remove();
    }
    if (liste.classList.contains('cp-liv-relie') !== vus.size > 0) liste.classList.toggle('cp-liv-relie', vus.size > 0);
    peintEtiquettes(tuiles, ordre, rc, liste, now);
  }

  /* ENH-568 : cinq livraisons dont quatre vers la même planète faisaient cinq
     traits qui se croisent. Chaque planète qui reçoit prend donc une couleur,
     et le trait ne se montre qu'au survol d'un nom (le sien) ou du compte des
     arrivées (tous ceux de la planète).
     ENH-690 : choix de Wilfried (2026-12-22, maquette A). Les bulles
     s'empilaient sur les coordonnées et débordaient sur la tuile voisine.
     Tout tient sur une ligne sous les coordonnées : « ↗ Atlas, Cronos » pour
     les départs, « ↙ 4 » pour les arrivées, sans bulle ni cadre. */
  // au-delà, la ligne ne tient plus dans la tuile : le reste passe dans « +N »
  const LIV_NOMS_MAX = 2;
  // une couleur par planète qui reçoit, dans l'ordre de la liste ; au-delà, on reprend
  const LIV_COULEURS = ['#8ea6ff', '#f0a050', '#6fd08c', '#e070c0', '#e0d060', '#60d0e0'];
  function montreTraits(liste, de, a, oui) {
    for (const c of [...liste.children]) {
      if (!c.classList || !c.classList.contains('cp-liv-trait') || c.dataset.a !== a || (de && c.dataset.de !== de)) continue;
      if (c.classList.contains('cp-vu') !== oui) c.classList.toggle('cp-vu', oui);
    }
  }
  function peintEtiquettes(tuiles, ordre, rc, liste, now) {
    const gidDe = sp => (sp.id || '').replace('planet-', '');
    const nomDe = g => { const sp = tuiles.find(x => gidDe(x) === g), n = sp && sp.querySelector('.planet-name'); return n ? n.textContent.trim() : g; };
    for (const sp of tuiles) {
      const g = gidDe(sp);
      // la planète qui reçoit : sa couleur, et son camion devient le compte des arrivées
      const couleur = rc.get(g) || '';
      // n'écrire que ce qui change : la page observe ses mutations et redessine
      const avant = sp.style.getPropertyValue ? sp.style.getPropertyValue('--cp-rc') : sp.style.props && sp.style.props['--cp-rc'];
      if (couleur && avant !== couleur) sp.style.setProperty('--cp-rc', couleur);
      else if (!couleur && avant) sp.style.removeProperty('--cp-rc');
      const c = [...sp.children].find(x => x.className === 'cp-liv');
      if (c) {
        if (couleur) {
          // flotte ou livraison : l'infobulle le dit, ligne par ligne
          const txt = '↙ ' + livsDe(g, now).length;
          if (c.dataset.trait !== '1') c.dataset.trait = '1';
          if (c.dataset.txt !== txt) c.dataset.txt = txt;
          if (!c.dataset.survol) {
            c.dataset.survol = '1';
            c.addEventListener('mouseenter', () => montreTraits(liste, '', g, true));
            c.addEventListener('mouseleave', () => montreTraits(liste, '', g, false));
          }
        } else if (c.dataset.trait) { delete c.dataset.trait; delete c.dataset.txt; }
      }
      // la planète qui envoie : le nom de chaque destination
      const vers = ordre.filter(p => p.de === g);
      let w = [...sp.children].find(x => x.className === 'cp-liv-envs');
      const cle = JSON.stringify(vers.map(p => [p.a, rc.get(p.a), nomDe(p.a), p.l.map(x => livPhrase(x, now))]));
      if (!vers.length) { if (w) w.remove(); continue; }
      // n'écrire que ce qui change : la page observe ses mutations et redessine
      if (w && w.dataset.cle === cle) continue;
      if (w) w.remove();
      w = sp.appendChild(document.createElement('span'));
      w.className = 'cp-liv-envs';
      w.dataset.cle = cle;
      w.dataset.n = String(vers.length);
      const dit = p => p.l.map(x => livPhrase(x, now) + ' · vers ' + nomDe(p.a)).join('\n');
      // la rangée du haut ne montre que le nombre : l'infobulle y nomme tout
      w.title = vers.map(dit).join('\n');
      const pose = (ps, cls, txt) => {
        const e = w.appendChild(document.createElement('span'));
        e.className = cls;
        e.textContent = txt;
        e.title = ps.map(dit).join('\n');
        e.addEventListener('mouseenter', () => { for (const p of ps) montreTraits(liste, g, p.a, true); });
        e.addEventListener('mouseleave', () => { for (const p of ps) montreTraits(liste, g, p.a, false); });
        return e;
      };
      for (const p of vers.slice(0, LIV_NOMS_MAX)) {
        const e = pose([p], 'cp-liv-env', nomDe(p.a));
        e.dataset.a = p.a;
        e.style.setProperty('--cp-rc', rc.get(p.a));
      }
      const reste = vers.slice(LIV_NOMS_MAX);
      if (reste.length) pose(reste, 'cp-liv-plus', '+' + reste.length);
    }
  }

  /* ENH-378 : demande de Wilfried (2026-12-06), « je ne comprends pas les
     rapports ». Le jeu peint chaque camp en vert ou en rouge selon ses pertes,
     mais ne dit ni qui a gagné, ni de quel côté est le joueur. Chaque rapport,
     dans la liste comme dans « Plus de détails », porte pourtant un bloc caché
     dont les attributs sont du JSON (relevé sur s284-fr le 2026-12-06) :
     `data-raw-fleets` (camp, joueur et son id, vaisseaux engagés) et
     `data-raw-result` (`winner`, butin, débris, valeur des pertes par camp).
     On lit ce verdict au lieu de le deviner des couleurs, et on le pose en
     clair sous le titre. Le joueur se reconnaît par l'id que le jeu met dans
     ses balises, à défaut par son pseudo : rien n'est écrit en dur. Le JSON
     vient du serveur du jeu mais nomme d'autres joueurs : il ne sort de la
     page que par `textContent`. */
  const SEL_COMBAT = '.rawMessageData[data-raw-messagetype="25"]';
  // l'en-tête d'un message, dans la liste et dans « Plus de détails »
  const TETES_MSG = ['msgHead', 'detail_msg_head'];
  // la sonde d'espionnage : un « combat » où l'un des camps n'avait qu'elle est un espionnage
  const ID_SONDE = 210;
  // les coordonnées d'une expédition : la position 16, hors du système
  const POS_EXPEDITION = /:16$/;
  const RES_COMBAT = { metal: 'métal', crystal: 'cristal', deuterium: 'deutérium', food: 'nourriture' };
  let combatsErr = '', combatsN = 0;
  /** Un attribut JSON du bloc caché, ou null s'il manque ou ne se lit pas. */
  const jsonDe = (el, a) => { try { return JSON.parse(el.getAttribute(a) || 'null'); } catch (e) { return null; } };
  /** Un montant comme le jeu les écrit : au million près au-delà, en entier en deçà. */
  const montant = n => n >= 1e6 ? (n / 1e6).toFixed(1).replace('.', ',').replace(/,0$/, '') + ' M'
    : String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const perteDit = n => n > 0 ? montant(n) : 'aucune perte';
  /**
   * Le verdict d'un rapport, vu du joueur.
   * @param {object[]} fleets les flottes du rapport (`data-raw-fleets`)
   * @param {object} res le résultat (`data-raw-result`)
   * @param {string} coords les coordonnées du combat
   * @param {{id: string, nom: string}} moi le joueur connecté
   * @returns {{issue: string, titre: string, lignes: string[]}}
   */
  function verdictCombat(fleets, res, coords, moi) {
    const camp = side => fleets.filter(f => f && f.side === side);
    const noms = side => [...new Set(camp(side).map(f => (f.player && f.player.name) || '').filter(Boolean))].join(', ') || '?';
    const perte = side => +((Array.isArray(res.totalValueOfUnitsLost) ? res.totalValueOfUnitsLost : [])
      .find(x => x && x.side === side) || {}).value || 0;
    // le nombre de sondes d'un camp qui n'avait qu'elles, sinon 0
    const sondes = side => {
      const v = camp(side).flatMap(f => Array.isArray(f.combatTechnologies) ? f.combatTechnologies : [])
        .filter(x => x && +x.amount > 0 && +x.technologyId < 400);
      return v.length && v.every(x => +x.technologyId === ID_SONDE) ? v.reduce((t, x) => t + +x.amount, 0) : 0;
    };
    const estMoi = f => f && f.player && (moi.id ? String(f.player.id) === moi.id : !!moi.nom && f.player.name === moi.nom);
    const mien = (fleets.find(estMoi) || {}).side || null;
    const lieuDef = camp('defender').map(f => f.spaceObject && f.spaceObject.name).find(Boolean);
    const lieu = (lieuDef ? lieuDef + ' ' : '') + (coords ? '[' + coords + ']' : '');
    const gagnant = res.winner === 'attacker' || res.winner === 'defender' ? res.winner : null;
    const pris = ((res.loot && Array.isArray(res.loot.resources)) ? res.loot.resources : [])
      .filter(x => x && +x.amount > 0).map(x => (RES_COMBAT[x.resource] || x.resource) + ' ' + montant(+x.amount)).join(', ');
    const pc = res.loot && res.loot.percentage != null ? ' (' + res.loot.percentage + ' %)' : '';
    const debris = ((res.debris && Array.isArray(res.debris.resources)) ? res.debris.resources : [])
      .reduce((t, x) => t + (+(x && x.total) || 0), 0);
    const lune = +((res.moonCreation || {}).chance) || 0;
    const fin = [debris > 0 ? 'Débris : ' + montant(debris) : '', lune > 0 ? 'Chance de lune : ' + lune + ' %' : ''].filter(Boolean);
    if (!mien) {
      const titre = gagnant ? 'Victoire des ' + (gagnant === 'attacker' ? 'attaquants' : 'défenseurs') + ' (' + noms(gagnant) + ')' : 'Match nul';
      return { issue: 'neutre', titre, lignes: [noms('attacker') + ' attaquait ' + lieu,
        noms('defender') + ' : ' + perteDit(perte('defender')) + ' · ' + noms('attacker') + ' : ' + perteDit(perte('attacker')),
        gagnant === 'attacker' && pris ? 'Butin' + pc + ' : ' + pris : '', ...fin].filter(Boolean) };
    }
    const lui = mien === 'attacker' ? 'defender' : 'attacker';
    const eux = noms(lui), pm = perte(mien), pl = perte(lui);
    let issue, titre;
    if (gagnant === mien) {
      issue = 'victoire'; titre = 'Victoire' + (mien === 'defender' && sondes(lui) ? ' · espionnage repoussé' : '');
    } else if (gagnant === lui) {
      const n = mien === 'attacker' ? sondes(mien) : 0;
      issue = 'defaite'; titre = 'Défaite' + (n ? ' · ' + (n > 1 ? 'tes ' + n + ' sondes ont été abattues' : 'ta sonde a été abattue') : '');
    } else {
      issue = 'nul'; titre = 'Match nul' + (pl > pm ? ' · à ton avantage' : pl < pm ? ' · à ton désavantage' : '');
    }
    const ns = issue === 'victoire' && mien === 'defender' ? sondes(lui) : 0;
    return { issue, titre, lignes: [
      /* En position 16, le lieu nommé est la planète de départ de la flotte :
         « tu défendais » telle planète tromperait, le combat a eu lieu là-bas. */
      POS_EXPEDITION.test(coords) ? "Combat d'expédition [" + coords + '] contre ' + eux
        : mien === 'defender' ? 'Tu défendais ' + lieu + ' contre ' + eux : 'Tu attaquais ' + lieu + ' de ' + eux,
      ns ? ns + (ns > 1 ? ' sondes' : ' sonde') + " d'" + eux + (ns > 1 ? ' abattues' : ' abattue') : '',
      'Tes pertes : ' + (pm > 0 ? montant(pm) : 'aucune') + ' · ' + eux + ' : ' + perteDit(pl),
      gagnant === 'attacker' && pris ? (mien === 'attacker' ? 'Butin rapporté' : 'Pillé chez toi') + pc + ' : ' + pris : '',
      ...fin].filter(Boolean) };
  }
  function peintCombats() {
    const moi = { id: String(meta('player-id') || ''), nom: meta('player-name') || '' };
    let n = 0;
    for (const raw of document.querySelectorAll(SEL_COMBAT)) {
      const hote = raw.parentNode;
      if (!hote) continue;
      let b = [...hote.children].find(c => c.classList.contains('copilote-combat'));
      const fleets = jsonDe(raw, 'data-raw-fleets'), res = jsonDe(raw, 'data-raw-result');
      if (!Array.isArray(fleets) || !fleets.length || !res || typeof res !== 'object') { if (b) b.remove(); continue; }
      const v = verdictCombat(fleets, res, raw.getAttribute('data-raw-coords') || '', moi);
      const cle = v.issue + '|' + v.titre + '|' + v.lignes.join('\n');
      n++;
      // Ne refaire le bandeau que si ce qu'il dit change : la page ne bouge pas pour rien.
      if (b && b.dataset.cle === cle) continue;
      if (b) b.remove();
      b = document.createElement('div');
      b.className = 'copilote-combat cp-combat-' + v.issue;
      b.dataset.cle = cle;
      b.appendChild(document.createElement('strong')).textContent = v.titre;
      for (const l of v.lignes) b.appendChild(document.createElement('span')).textContent = l;
      /* Sous l'en-tête du message, pas contre le bloc caché : dans la liste
         il précède l'en-tête, dans « Plus de détails » il le suit. */
      const kids = [...hote.children], i = kids.findIndex(c => TETES_MSG.some(t => c.classList.contains(t)));
      hote.insertBefore(b, i >= 0 ? kids[i + 1] || null : raw);
    }
    combatsN = n;
  }

  const STYLE = `.copilote-heure{text-decoration:underline dotted;text-underline-offset:3px}
#planetList.copilote-ordre{display:flex;flex-direction:column}
#planetList .smallplanet.cp-ici{background:rgba(153,204,0,.16);box-shadow:inset 4px 0 0 #9c0,0 0 0 1px #9c0;border-radius:6px}
#planetList.copilote-ordre.cp-planetes-haut{flex-direction:row}
.cp-carre{display:inline-block;width:8px;height:8px;margin-right:4px;border-radius:1px;box-shadow:0 0 0 1px #000;vertical-align:middle}
.cp-carre-metal{background:#b9c3d9}.cp-carre-crystal{background:#6fd2ff}.cp-carre-deut{background:#4fdeb0}
.cp-grp-metal{--cp-grp:rgba(185,195,217,.7)}.cp-grp-crystal{--cp-grp:rgba(111,210,255,.7)}.cp-grp-deut{--cp-grp:rgba(79,222,176,.7)}
#planetList.copilote-ordre:not(.cp-planetes-haut) .cp-grp{border-left:1px solid var(--cp-grp);border-right:1px solid var(--cp-grp);box-sizing:border-box;margin-top:0;margin-bottom:0}
#planetList.copilote-ordre:not(.cp-planetes-haut) .cp-grp-debut{border-top:1px solid var(--cp-grp);border-radius:6px 6px 0 0;margin-top:6px !important}
#planetList.copilote-ordre:not(.cp-planetes-haut) .cp-grp-fin{border-bottom:1px solid var(--cp-grp);border-bottom-left-radius:6px;border-bottom-right-radius:6px}
#planetList.copilote-ordre:not(.cp-planetes-haut) .cp-grp-debut.cp-grp-fin{border-radius:6px}
#planetList.copilote-ordre:not(.cp-planetes-haut) .cp-grp-debut{position:relative;margin-top:16px !important}
#planetList.copilote-ordre:not(.cp-planetes-haut) .cp-grp-debut::before{position:absolute;left:8px;top:-14px;
font:700 9px/12px Arial,sans-serif;letter-spacing:.08em;color:var(--cp-grp);pointer-events:none}
#planetList.copilote-ordre:not(.cp-planetes-haut) .cp-grp-debut.cp-grp-metal::before{content:"MÉTAL"}
#planetList.copilote-ordre:not(.cp-planetes-haut) .cp-grp-debut.cp-grp-crystal::before{content:"CRISTAL"}
#planetList.copilote-ordre:not(.cp-planetes-haut) .cp-grp-debut.cp-grp-deut::before{content:"DEUTÉRIUM"}
li.technology.copilote-next{position:relative;outline:2px solid var(--cp-accent);outline-offset:2px;border-radius:4px}
.copilote-tag{position:absolute;top:3px;right:3px;z-index:5;pointer-events:none;max-width:calc(100% - 6px);
overflow:hidden;background:var(--cp-accent);color:var(--cp-encre) !important;font:700 11px/1.5 Arial,sans-serif;padding:0 5px;
border-radius:4px;white-space:nowrap;box-shadow:0 1px 3px var(--cp-ombre-portee)}
/* Deux teintes : la cible du plan est bleue, ta priorité est ambre ; ta demande
   que le panneau n'a pas encore reprise garde l'ambre, mais en retrait : cerclée
   et atténuée, pour qu'on la voie comme provisoire. */
.copilote-tag.cp-tag-prio{background:var(--cp-attention)}
.copilote-tag.cp-tag-attente{background:var(--cp-attention);box-shadow:inset 0 0 0 1px var(--cp-encre),0 1px 3px var(--cp-ombre-portee);opacity:.8}
/* Le champ du clic droit et son refus : posés sur la tuile, retirés après.
   Tout est en !important, et la tuile est hissée tant que le champ est ouvert.
   Nos nœuds vivent dans le DOM du jeu, dont la feuille est plus spécifique que
   la nôtre : elle gagnait sur le fond, sur la largeur, et surtout sur le
   z-index — ramené de 50 à 2, le champ passait sous le titre de section, qui
   avalait le clic. Hisser la tuile elle-même, et pas seulement le champ, est
   ce qui tient aussi quand elle fabrique son propre contexte d'empilement :
   un enfant n'en sort jamais, si haut soit son z-index. Ces règles ne visent
   que nos classes, le poids ne déborde donc sur rien du jeu, et tout revient
   en place quand le champ se ferme. */
.cp-prio-hote{position:relative !important;z-index:2147483000 !important}
.cp-prio-champ,.cp-prio-refus{position:absolute !important;left:2px !important;right:2px !important;
bottom:2px !important;width:auto !important;height:auto !important;min-width:0 !important;max-width:none !important;
z-index:2147483000 !important;box-sizing:border-box !important;
margin:0 !important;padding:3px 5px !important;border-radius:3px !important;font:12px/1.3 Arial,sans-serif !important}
.cp-prio-champ{border:1px solid var(--cp-accent) !important;background:var(--cp-creux) !important;color:var(--cp-texte) !important;
-webkit-appearance:none !important;appearance:none !important;text-align:left !important}
.cp-prio-refus{border:1px solid var(--cp-accent) !important;background:var(--cp-creux) !important;color:var(--cp-texte) !important;
pointer-events:none !important;bottom:auto !important;top:2px !important}
.copilote-eta{position:relative;z-index:2;display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;margin:6px 0;padding:5px 8px;
border:1px solid color-mix(in srgb,var(--cp-accent) 45%,transparent);border-left:3px solid var(--cp-accent);border-radius:4px;
background:var(--cp-surface);box-shadow:0 2px 10px var(--cp-ombre-portee);
color:var(--cp-texte);font:400 12px/1.5 Arial,sans-serif;text-shadow:none}
.copilote-eta .cp-eta-quand{font-weight:700}
.copilote-eta .cp-eta-modele{flex-basis:100%;font-weight:700;color:var(--cp-accent-vif)}
.copilote-eta[data-lot]{gap:0 8px;margin:2px 0;padding:2px 6px;font-size:11px;line-height:1.3}
.copilote-eta[data-pied]{position:absolute;left:5px;right:5px;bottom:4px;margin:0;z-index:3}
.copilote-eta[data-lot] .copilote-go{padding:1px 6px}
.copilote-eta[data-lot] .copilote-go+.copilote-go{margin-left:0}
.copilote-eta[data-lot] .cp-eta-liv{flex:1 1 100%}
.copilote-eta .cp-eta-depuis{font-weight:700;color:var(--cp-accent-vif)}
.copilote-eta .copilote-go.cp-part{margin-left:0;padding:0 5px;font-size:11px}
.copilote-eta .copilote-go+.copilote-go{margin-left:0}
.copilote-ferraille{clear:both;margin:8px 10px 6px;padding:8px 10px;border:1px solid color-mix(in srgb,var(--cp-accent) 45%,transparent);
border-left:3px solid var(--cp-accent);border-radius:4px;background:var(--cp-surface);color:var(--cp-texte);
font:400 12px/1.4 Arial,sans-serif;text-shadow:none}
.copilote-lfchoix{margin:6px 0 2px;padding:4px 8px;border-radius:4px;font-size:11px;color:var(--cp-doux);border:1px dashed color-mix(in srgb,var(--cp-accent) 35%,transparent)}
.copilote-lfchoix.cp-lfc-top{color:var(--cp-accent-vif);font-weight:700;border-style:solid;background:color-mix(in srgb,var(--cp-accent) 14%,transparent)}
.copilote-ferraille .cp-fer-tete{font-weight:700;color:var(--cp-accent-vif);margin-bottom:2px}
.copilote-ferraille .cp-fer-place,.copilote-ferraille .cp-fer-pied,.copilote-ferraille .cp-fer-vide{color:var(--cp-doux)}
.copilote-ferraille table{width:100%;border-collapse:collapse;margin:6px 0}
.copilote-ferraille th{text-align:left;font-weight:700;color:var(--cp-doux);padding:2px 4px;border-bottom:1px solid color-mix(in srgb,var(--cp-accent) 30%,transparent)}
.copilote-ferraille td{padding:2px 4px;vertical-align:top}
.copilote-ferraille .cp-fer-ok{color:var(--cp-bon,inherit)}
.copilote-ferraille .cp-fer-limite{color:var(--cp-attention);font-weight:700}
.copilote-ferraille .cp-fer-bloque{color:var(--cp-mauvais);font-weight:700}
.copilote-ferraille .cp-fer-conseil{font-weight:700;color:var(--cp-accent-vif)}
.copilote-ferraille .cp-fer-remplir{margin:2px 0 6px;padding:4px 10px;border:1px solid var(--cp-accent);border-radius:4px;background:color-mix(in srgb,var(--cp-accent) 25%,transparent);color:var(--cp-accent-vif);font-weight:700;cursor:pointer}
.copilote-ferraille .cp-fer-remplir:hover{background:color-mix(in srgb,var(--cp-accent) 40%,transparent)}
.copilote-geste{margin:6px 10px;padding:6px 10px;border-radius:6px;border:1px solid var(--cp-attention,#ffc95c);color:var(--cp-attention,#ffc95c);font-size:12px;line-height:1.4}
.copilote-foreuses{clear:both;margin:6px 0 0;padding:4px 8px;border-left:3px solid #e0a030;color:#f0d8a0;font-size:12px;line-height:1.35}
.copilote-vols{clear:both;position:relative;z-index:2;height:30px;margin:4px 20px 0}
.copilote-vols .cp-vol-ligne{position:absolute;top:6px;display:inline-flex;gap:10px;white-space:nowrap;padding:3px 8px;
border:1px solid color-mix(in srgb,var(--cp-accent) 45%,transparent);border-radius:4px;background:var(--cp-surface);
color:var(--cp-texte);font:400 12px/1.4 Arial,sans-serif;text-shadow:none}
.copilote-vols .cp-vol-ligne::before{content:'';position:absolute;top:-6px;left:var(--cp-fleche,50%);margin-left:-6px;
border:6px solid transparent;border-top:0;border-bottom-color:var(--cp-accent)}
.copilote-vols .cp-vol-total{font-weight:700;color:var(--cp-accent-vif)}
.copilote-eta .cp-eta-liv{color:var(--cp-doux)}
.copilote-eta .cp-eta-avis{flex-basis:100%;font-weight:700;color:var(--cp-attention)}
.copilote-eta .copilote-go{margin-left:auto;padding:2px 8px;border-radius:3px;white-space:nowrap;
background:var(--cp-accent);color:var(--cp-encre) !important;font-weight:700;text-decoration:none}
.copilote-eta .copilote-go:hover{background:var(--cp-accent-vif);color:var(--cp-encre) !important}
.copilote-tour{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 8px;padding:8px 10px;
border:1px solid color-mix(in srgb,var(--cp-accent) 45%,transparent);border-left:3px solid var(--cp-accent);border-radius:4px;
background:var(--cp-surface);box-shadow:0 2px 10px var(--cp-ombre-portee)}
.copilote-pin{display:inline-block;padding:3px 9px;border-radius:3px;background:var(--cp-accent);
color:var(--cp-encre) !important;font:700 12px/1.5 Arial,sans-serif;text-decoration:none;text-shadow:none}
.copilote-pin:hover{background:var(--cp-accent-vif);color:var(--cp-encre) !important}
.copilote-pin.copilote-ici{background:transparent;color:var(--cp-texte) !important;box-shadow:inset 0 0 0 1px var(--cp-accent)}
.copilote-pin.copilote-gris{background:transparent;color:var(--cp-doux) !important;font-weight:400;
box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--cp-accent) 30%,transparent)}
.copilote-pin.copilote-gris:hover{background:color-mix(in srgb,var(--cp-accent) 14%,transparent);color:var(--cp-texte) !important}
/* La tournée tient en une rangée de puces sous son titre. Une pastille ronde
   en tête de puce dit l'état — verte prête, ambre file occupée, creuse à
   payer — à la place des libellés de groupe, qui coûtaient une ligne chacun. */
.copilote-zone[data-zone="tour"] .copilote-pin{display:inline-flex;align-items:center;gap:5px;padding:1px 8px}
.copilote-zone[data-zone="tour"] .copilote-pin::before{content:"";flex:0 0 auto;width:7px;height:7px;border-radius:50%;
background:var(--cp-bon);box-shadow:0 0 0 1px var(--cp-encre)}
.copilote-zone[data-zone="tour"] .copilote-pin.copilote-ici::before{box-shadow:none}
.copilote-zone[data-zone="tour"] .copilote-pin.cp-file::before{background:var(--cp-attention);box-shadow:none}
.copilote-zone[data-zone="tour"] .copilote-pin.cp-payer::before{background:transparent;box-shadow:inset 0 0 0 1px var(--cp-faible)}
/* Une file qui tourne n'est pas un manque : elle se finit toute seule, et
   l'ambre le dit — la même couleur que la pastille d'attente sur les cases. */
.copilote-pin.cp-file{color:var(--cp-texte) !important;
box-shadow:inset 0 0 0 1px var(--cp-attention)}
/* Le panneau de détail d'une case n'est pas dans le flux : le jeu le pose en
   absolu sur le bandeau de titre, toujours 300 px de haut. Les pages dont le
   bandeau en fait 250 lui laissent donc 50 px de trop, qui retombaient sur le
   haut de la bande — on la voyait par-dessous, dépassant du panneau. Le temps
   qu'il est ouvert, le bandeau prend la taille du panneau qui le couvre : la
   bande descend d'autant, et les pages dont le bandeau fait déjà 300 px ne
   bougent pas. */
.maincontent:has(#technologydetails_wrapper.slide-up) > div > header{min-height:300px}
.copilote-bande{display:flex;flex-wrap:wrap;gap:14px;width:100%;box-sizing:border-box;
flex-basis:100%;grid-column:1/-1;
margin:8px 0 12px;padding:7px 10px;border:1px solid color-mix(in srgb,var(--cp-accent) 45%,transparent);
border-left:3px solid var(--cp-accent);background:var(--cp-surface);box-shadow:0 2px 10px var(--cp-ombre-portee);
font:400 12px/1.6 Arial,sans-serif;color:var(--cp-texte);text-shadow:none}
.copilote-combat{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 12px;margin:6px 8px;padding:5px 10px;
border:1px solid color-mix(in srgb,var(--cp-c) 45%,transparent);border-left:4px solid var(--cp-c);border-radius:4px;
background:color-mix(in srgb,var(--cp-c) 12%,var(--cp-surface));color:var(--cp-texte);font:400 12px/1.5 Arial,sans-serif;text-shadow:none}
.copilote-combat > strong{flex:0 0 100%;color:var(--cp-c);font-size:14px}
.copilote-combat.cp-combat-victoire{--cp-c:var(--cp-bon)}.copilote-combat.cp-combat-defaite{--cp-c:var(--cp-mauvais)}
.copilote-combat.cp-combat-nul{--cp-c:var(--cp-attention)}.copilote-combat.cp-combat-neutre{--cp-c:var(--cp-accent)}
.copilote-livraisons{margin:8px 0;padding:6px 10px;border:1px solid color-mix(in srgb,var(--cp-accent) 45%,transparent);
border-left:3px solid var(--cp-accent);background:var(--cp-surface);font:400 12px/1.6 Arial,sans-serif;color:var(--cp-texte);text-shadow:none}
.copilote-livraisons > div::before{content:"🚚 "}
#planetList .smallplanet{position:relative}
#planetList .smallplanet .cp-liv{position:absolute;right:2px;bottom:2px;z-index:3;font:12px/1 Arial,sans-serif;cursor:help}
#planetList .smallplanet .cp-liv::before{content:"🚚"}
/* ENH-690 : une seule ligne, sous les coordonnées que le jeu pose à droite de l'image */
#planetList .smallplanet .cp-liv[data-trait]{right:5px;bottom:4px;font:700 10px/12px Arial,sans-serif;color:var(--cp-rc);white-space:nowrap;text-shadow:0 1px 2px #000}
#planetList .smallplanet .cp-liv[data-trait]::before{content:attr(data-txt)}
#planetList .smallplanet .cp-liv-envs{position:absolute;left:33%;right:5px;bottom:4px;z-index:3;display:flex;gap:3px;overflow:hidden;
font:400 10px/12px Arial,sans-serif;white-space:nowrap;color:#8b95a8;text-shadow:0 1px 2px #000}
#planetList .smallplanet:has(.cp-liv[data-trait]) .cp-liv-envs{right:23px}
#planetList .smallplanet .cp-liv-envs::before{content:"↗"}
#planetList .smallplanet .cp-liv-env{min-width:0;overflow:hidden;text-overflow:ellipsis;color:var(--cp-rc);cursor:help}
#planetList .smallplanet .cp-liv-plus{flex:none;cursor:help}
/* la rangée du haut n'a qu'une ligne : les nombres suivent le nom, à la couleur du texte du panneau */
#planetList.cp-planetes-haut .smallplanet .cp-liv[data-trait],#planetList.cp-planetes-haut .smallplanet .cp-liv-envs{position:static;margin-right:6px;
color:var(--cp-texte);text-shadow:none;cursor:help}
#planetList.cp-planetes-haut .smallplanet .cp-liv-envs::before{content:"↗ " attr(data-n)}
#planetList.cp-planetes-haut .smallplanet .cp-liv-envs > span{display:none}
#planetList.cp-liv-relie{position:relative}
#planetList .cp-liv-trait{position:absolute;z-index:4;pointer-events:none;box-sizing:border-box;border:2px dashed var(--cp-rc,var(--cp-accent));
opacity:0;transition:opacity .12s}
#planetList .cp-liv-trait.cp-vu{opacity:1}
#planetList .cp-liv-trait.cp-liv-col{border-left:0;border-radius:0 8px 8px 0}
#planetList .cp-liv-trait.cp-liv-rang{border-top:0;border-radius:0 0 8px 8px}
#planetList .cp-liv-camion{position:absolute;pointer-events:none;padding:2px;border-radius:50%;
background:var(--cp-surface);box-shadow:0 0 0 1px var(--cp-rc,var(--cp-accent));font:13px/1 Arial,sans-serif}
#planetList .cp-liv-camion::before{content:"🚚"}
#planetList .cp-liv-col .cp-liv-camion{right:-12px;top:50%;transform:translateY(-50%)}
#planetList .cp-liv-rang .cp-liv-camion{bottom:-12px;left:50%;transform:translateX(-50%)}
#planetList .cp-liv-point{position:absolute;width:6px;height:6px;border-radius:50%;background:var(--cp-rc,var(--cp-accent))}
#planetList .cp-liv-pointe{position:absolute;width:0;height:0;border:5px solid transparent}
#planetList .cp-liv-col .cp-liv-point{left:-4px}
#planetList .cp-liv-col .cp-liv-pointe{left:-7px;border-left:0;border-right:7px solid var(--cp-rc,var(--cp-accent))}
#planetList .cp-liv-col[data-sens="haut"] .cp-liv-pointe,#planetList .cp-liv-col[data-sens="bas"] .cp-liv-point{top:-6px}
#planetList .cp-liv-col[data-sens="bas"] .cp-liv-pointe,#planetList .cp-liv-col[data-sens="haut"] .cp-liv-point{bottom:-6px}
#planetList .cp-liv-rang .cp-liv-point{top:-4px}
#planetList .cp-liv-rang .cp-liv-pointe{top:-7px;border-top:0;border-bottom:7px solid var(--cp-rc,var(--cp-accent))}
#planetList .cp-liv-rang[data-sens="droite"] .cp-liv-pointe,#planetList .cp-liv-rang[data-sens="gauche"] .cp-liv-point{right:-6px}
#planetList .cp-liv-rang[data-sens="gauche"] .cp-liv-pointe,#planetList .cp-liv-rang[data-sens="droite"] .cp-liv-point{left:-6px}
.copilote-zone{min-width:0}
.copilote-zone[data-zone="tour"]{flex:1 1 100%;display:flex;flex-wrap:wrap;gap:6px;align-content:flex-start}
.copilote-zone[data-zone="tour"]::before{flex:0 0 100%}
.copilote-zone::before{content:attr(data-titre);display:block;margin-bottom:4px;
font-size:11px;letter-spacing:.08em;color:var(--cp-accent)}
`;

  /* Recharger l'extension sans recharger la page réinjecte ce script : le code
     est neuf, mais le <style> posé par la version d'avant est toujours dans la
     page. Le garder laissait les éléments neufs sans aucune règle — une barre
     et une bande en texte brut. On repose donc la feuille une fois par vie du
     script, en retirant celle qu'on trouve. */
  let styleFait = false;

  /** Pose, recolore ou retire le liseré de la planète ouverte (ENH-213).
      Une planète que le panneau ne connaît pas n'en a pas : une couleur au
      hasard ferait croire à une autre. N'écrit que ce qui change, sinon
      chaque dessin secouerait la page et rappellerait le dessin. */
  function peintLisere() {
    const t = liseres[meta('planet-id')];
    let l = document.getElementById('copilote-lisere');
    if (!t || !Number.isInteger(t.pc)) { if (l) l.remove(); return; }
    if (!l) {
      l = document.createElement('div');
      l.id = 'copilote-lisere';
      l.className = 'copilote-lisere';
      document.body.appendChild(l);
    }
    const pc = 'var(--p' + t.pc + ')';
    if (l.dataset.pc !== pc) { l.dataset.pc = pc; l.style.setProperty('--pc', pc); }
    l.classList.toggle('copilote-lisere-lune', !!t.lune);
  }

  function paint() {
    // un script plus neuf a pris la page : le nôtre ne dessine plus
    if (!vivant) return;
    if (!styleFait) {
      styleFait = true;
      const vieille = document.getElementById('copilote-style');
      if (vieille) vieille.remove();
      const st = document.createElement('style');
      st.id = 'copilote-style';
      st.textContent = STYLE + '\n' + LEAN + '\n' + LARGE + '\n' + PEAU;
      document.head.appendChild(st);
    }
    document.documentElement.classList.toggle('copilote-lean', lean);
    /* L'habillage choisi dans le panneau, et la page du jeu ouverte : les
       couleurs de nos nœuds en découlent, et rien d'autre. */
    document.documentElement.dataset.cpSkin = panneau;
    document.documentElement.dataset.cpPage = pageCourante();
    /* Le menu vit sur toutes les pages du jeu, celles que le copilote ne
       connaît pas comprises : c'est un moyen d'en partir, pas un conseil. */
    try { peintMenu(); } catch (e) {}
    try { peintLisere(); } catch (e) {}
    try { heuresIci(); } catch (e) {}
    /* La largeur se pose avant le reste : la bande et les pastilles se placent
       dans une page dont le cadre a déjà sa forme. */
    try { poseLargeur(); } catch (e) { largeEtat = 'erreur ' + String((e && e.message) || e).slice(0, 40); }
    try { poseOrdrePlanetes(); } catch (e) {}
    try { poseIci(); } catch (e) {}
    const dit = marques(meta('planet-id'));
    const aFaire = aCommander(meta('planet-id'));
    document.querySelectorAll('li.technology.copilote-next').forEach(li => {
      if (!dit[li.dataset.technology] && !aFaire[li.dataset.technology]) {
        li.classList.remove('copilote-next');
        const t = li.querySelector('.copilote-tag');
        if (t) t.remove();
      }
    });
    for (const [tech, m] of Object.entries(dit)) {
      const li = document.querySelector(`li.technology[data-technology="${tech}"]`);
      if (!li) continue;
      li.classList.add('copilote-next');
      // Court exprès : la tuile est petite et affiche déjà son niveau courant
      // en bas. L'infobulle porte la phrase entière.
      let tag = li.querySelector('.copilote-tag');
      if (!tag) { tag = document.createElement('span'); li.appendChild(tag); }
      /* La pastille se met à jour sur place : la source ou le niveau peuvent
         changer sans que la tuile cesse d'être marquée. N'écrire que ce qui
         diffère, sinon la page bouge à chaque dessin et le dessin la rappelle. */
      const v = MARQUE[m.src], txt = '→ ' + m.lvl;
      if (tag.className !== 'copilote-tag' + v.cls) tag.className = 'copilote-tag' + v.cls;
      if (tag.textContent !== txt) tag.textContent = txt;
      if (tag.title !== v.titre(m.lvl)) tag.title = v.titre(m.lvl);
    }
    /* ENH-214 : une arme ou un vaisseau se commande par quantité. La case est
       entourée comme une tuile de bâtiment, et la pastille dit combien en
       commander. Le champ de quantité n'est rempli que pour la case d'un lien
       qui porte `cpnombre` (ENH-228, poseNombre). */
    for (const [tech, n] of Object.entries(aFaire)) {
      if (dit[tech]) continue;
      const li = document.querySelector(`li.technology[data-technology="${tech}"]`);
      if (!li) continue;
      li.classList.add('copilote-next');
      let tag = li.querySelector('.copilote-tag');
      if (!tag) { tag = document.createElement('span'); li.appendChild(tag); }
      const txt = '+' + n, titre = MARQUE_COMMANDE(n);
      if (tag.className !== 'copilote-tag') tag.className = 'copilote-tag';
      if (tag.textContent !== txt) tag.textContent = txt;
      if (tag.title !== titre) tag.title = titre;
    }
    paintEta();
    try { poseCharge(); } catch (e) { chargeEtat = 'erreur ' + String((e && e.message) || e).slice(0, 40); }
    try { poseDureeExpo(); } catch (e) { dureeEtat = 'erreur ' + String((e && e.message) || e).slice(0, 40); }
    try { poseVitesse(); } catch (e) { vitesseEtat = 'erreur ' + String((e && e.message) || e).slice(0, 40); }
    try { poseNombre(); } catch (e) { nombreEtat = 'erreur ' + String((e && e.message) || e).slice(0, 40); }
    try { demandePrioLivree(); } catch (e) { prioLivEtat = 'erreur ' + String((e && e.message) || e).slice(0, 40); }
    try { demandeLotLivre(); } catch (e) { lotLivEtat = 'erreur ' + String((e && e.message) || e).slice(0, 40); }
    try { peintVols(); volsErr = ''; } catch (e) { volsErr = String((e && e.message) || e).slice(0, 40); }
    try { peintGeste(); gesteErr = ''; } catch (e) { gesteErr = String((e && e.message) || e).slice(0, 40); }
    try { peintFerraille(); ferrailleErr = ''; } catch (e) { ferrailleErr = String((e && e.message) || e).slice(0, 40); }
    try { peintChoixTechno(); lfChoixErr = ''; } catch (e) { lfChoixErr = String((e && e.message) || e).slice(0, 40); }
    try { peintLivraisons(); livsErr = ''; } catch (e) { livsErr = String((e && e.message) || e).slice(0, 40); }
    try { peintCombats(); combatsErr = ''; } catch (e) { combatsErr = String((e && e.message) || e).slice(0, 40); }
    /* Le témoin se lit après : une anomalie de la page ne doit pas emporter le
       seul moyen de savoir ce qui s'est passé. */
    try { peintBande(); bandeErr = ''; } catch (e) { bandeErr = String((e && e.message) || e).slice(0, 60); }
    try { peintPeau(); } catch (e) { peauEtat = 'erreur ' + String((e && e.message) || e).slice(0, 40); }
    // Témoin lisible depuis la console de la page : le script vit dans un
    // monde isolé, donc ses variables y sont invisibles. L'heure dit s'il
    // tourne encore, le reste dit ce qu'il a reçu du panneau.
    document.documentElement.dataset.copilote = [
      new Date().toTimeString().slice(0, 8),
      'planetes=' + (Object.keys(hints).join('|') || '-'),
      'debits=' + (Object.keys(rates).join('|') || '-'),
      // Un silence de la ligne de livraison se diagnostique d'ici : qui peut
      // livrer cette planète, et avec quelle flotte.
      'donneurs=' + (!cargo ? 'charge ancienne'
        : (donors[meta('planet-id')] || []).map(s => `${s.n}:${s.lc}GT+${s.sc}PT`).join('|') || 'aucun'),
      'livraison=' + livNote,
      // la charge d'un transport : `attend` tant que ses champs sont masqués
      'charge=' + chargeEtat,
      'expo=' + dureeEtat,
      'vitesse=' + vitesseEtat,
      'vols=' + (volsErr || (volsEl ? 'posé' : '-')),
      'geste=' + (gesteErr || (gesteEl ? 'posé' : '-')),
      'ferraille=' + (ferrailleErr || (ferrailleEl ? 'posé' : '-')) + '/' + ferrailleRemplie,
      'lfchoix=' + (lfChoixErr || lfChoixPoses),
      'livraisons=' + (livsErr || (livsEl ? 'posé' : '-')),
      // ENH-378 : combien de rapports de combat portent leur verdict
      'combats=' + (combatsErr || combatsN),
      // ENH-228 : le champ Nombre d'une case ouverte par Ressources en trop
      'nombre=' + nombreEtat,
      // ENH-207 : la priorité demandée par une page Flotte ouverte par Livrer
      'prio-livree=' + prioLivEtat,
      'lot-livre=' + lotLivEtat,
      /* Une barre absente a trois causes : la tournée n'est pas publiée (le
         panneau n'a pas été ouvert sur Aujourd'hui depuis la mise à jour),
         aucune tuile n'est ouverte, ou moins de deux planètes connaissent son
         niveau. Le témoin dit les deux premières d'un coup d'œil. */
      'tournee=' + (tuileEnMain() || '-') + ':' + Object.keys(tour).length,
      // `sans-middle` : la colonne du jeu n'a pas été trouvée, la bande n'a
      // nulle part où se poser ; `rien` : elle n'a rien à dire.
      'bande=' + (bandeErr ? 'erreur ' + bandeErr
        : !document.getElementById('middle') ? 'sans-middle'
        : !document.querySelector('.copilote-bande') ? 'rien'
        : pastilles().length
          // combien de fois la bande a été reposée : si ce compte grimpe seul,
          // c'est le jeu qui l'emporte à chaque rafraîchissement de sa page
          + '@' + poses),
      'menu=' + menuEtat + (noshop ? ' sans-boutique' : ''),
      'large=' + largeEtat,
      'peau=' + peauEtat,
      'ici=' + meta('planet-id'),
      'epure=' + (lean ? 1 : 0)
    ].join(' ');
  }

  try {
    const take = skin => {
      hints = (skin && skin.hints) || {};
      commande = (skin && skin.commande) || {};
      prio = (skin && skin.prio) || {};
      rates = (skin && skin.rates) || {};
      donors = (skin && skin.donors) || {};
      defLot = (skin && skin.defLot) || {};
      convoi = (skin && skin.convoi) || null;
      cargo = (skin && skin.cargo) || null;
      lean = !!(skin && skin.lean);
      noshop = !!(skin && skin.noshop);
      large = !!(skin && skin.large);
      peau = !!(skin && skin.peau);
      clair = !!(skin && skin.clair);
      panneau = (skin && skin.panneau) || 'relief';
      colonne = (skin && skin.colonne) || [];
      teintes = (skin && skin.teintes) || {};
      liseres = (skin && skin.liseres) || {};
      tour = (skin && skin.tour) || {};
      rq = (skin && skin.rq) || 0;
      band = (skin && skin.band) || {};
      ordrePl = (skin && skin.ordrePl) || null;
      ici = !!(skin && skin.ici);
      ferraille = (skin && skin.ferraille) || null;
      lfChoix = (skin && skin.lfChoix) || null;
      livs = (skin && skin.livs) || {};
    };
    chrome.storage.local.get('skin', v => { take(v && v.skin); paint(); });
    /* Un miroir synchrone de `prioAsk` : le dessin d'une carte ne peut pas
       attendre un `get`, qui est asynchrone. Il s'amorce une fois, puis suit
       `onChanged` — qui sonne aussi dans le contexte qui écrit, donc nos
       propres demandes y arrivent sans code en plus. Le panneau vide la clé en
       la retirant : plus de valeur, plus de demande. */
    let askVu = false;
    const prends = l => { asks = Array.isArray(l) ? l : []; paint(); };
    chrome.storage.onChanged.addListener((ch, area) => {
      if (area !== 'local') return;
      if (ch.skin) { take(ch.skin.newValue); paint(); }
      // un changement plus neuf que l'amorce : la réponse tardive du `get` ne le défait pas
      if (ch.prioAsk) { askVu = true; prends(ch.prioAsk.newValue); }
    });
    try { chrome.storage.local.get('prioAsk', v => { if (!askVu) prends(v && v.prioAsk); }); } catch (e) {}
    /* Le mode des heures vit dans le stockage partagé, où l'interrupteur du
       panneau l'écrit : basculer là-bas repeint les heures ici, sans recharger. */
    const prendsMode = m => { const v = m === 'local' ? 'local' : 'server'; if (v !== heuresMode) { heuresMode = v; paint(); } };
    let modeVu = false;
    try {
      chrome.storage.onChanged.addListener((ch, area) => {
        if (area === 'sync' && ch.timeMode) { modeVu = true; prendsMode(ch.timeMode.newValue); }
      });
      chrome.storage.sync.get('timeMode', v => { if (!modeVu) prendsMode(v && v.timeMode); });
    } catch (e) {}
  } catch (e) {}

  let last = '', dirty = true;
  /** Sends the snapshot to the extension only when something changed. */
  function send() {
    if (!dirty) return;
    dirty = false;
    const s = snapshot();
    if (!s) return;
    const key = JSON.stringify({ ...s, at: 0 });
    if (key === last) return;
    last = key;
    try { chrome.runtime.sendMessage({ type: 'snapshot', data: s }).catch(() => {}); } catch (e) {}
  }

  /* Le jeu refait tout le panneau de détail à chaque tuile ouverte, ce qui
     emporte notre ligne : attendre le tour de garde suivant la faisait
     clignoter, absente jusqu'à cinq secondes. On repeint donc dès que la page
     bouge, en groupant les secousses — le jeu en produit à chaque seconde pour
     ses propres comptes à rebours. Repeindre n'écrit rien quand rien n'a
     changé, donc la secousse que nous causons nous-mêmes s'arrête là.
     L'envoi du relevé, lui, reste au rythme de garde : c'est le coûteux. */
  /* Le refus du clic droit, et le champ qui peut être ouvert : déclarés avant tout
     écouteur qui les appelle. Le refus reste sur la tuile jusqu'au prochain clic
     ou clic droit : il est ancré sur la tuile que le joueur vient de viser, il n'y
     en a jamais qu'un, et un message qui s'efface seul se manque quand les yeux
     sont sur le jeu. */
  let refusEl = null, refusHote = null, fermeChamp = null;
  const effaceRefus = () => {
    if (refusEl) refusEl.remove();
    // l'hôte garde sa position tant qu'un champ y est ouvert
    if (refusHote && !fermeChamp) refusHote.classList.remove('cp-prio-hote');
    refusEl = refusHote = null;
  };
  const refuse = (hote, txt) => {
    effaceRefus();
    refusEl = document.createElement('span');
    refusEl.className = 'cp-prio-refus';
    refusEl.textContent = txt;
    refusHote = hote;
    hote.classList.add('cp-prio-hote');
    hote.appendChild(refusEl);
  };

  /* Un seul écouteur, par délégation : le jeu refait sa liste de tuiles à tout
     bout de champ, et un écouteur par tuile mourrait avec elle. Écouter n'est
     pas cliquer — rien n'est écrit dans la page. */
  document.addEventListener('click', e => {
    effaceRefus();
    const li = e.target && e.target.closest && e.target.closest('li.technology[data-technology]');
    if (!li) return;
    tuileVue = li.dataset.technology || '';
    paint();
  });

  /* Le niveau visé que le joueur a déjà dit pour cette tuile : la demande que la
     page vient de poster l'emporte, car le panneau ne l'a peut-être pas encore
     placée (planète jamais relevée) et `prio` ne la porte pas. Une demande à 0 est
     un retrait : il n'y a plus de cible. Pure, pour que le dessin de la carte
     dise la même chose que le champ.
     @returns {number|null} */
  /* La demande postée pour cette tuile, ou undefined : une par tuile. */
  function demandeDe(liste, gid, tech) {
    return (Array.isArray(liste) ? liste : [])
      .find(x => x && String(x.gid) === String(gid) && String(x.tech) === String(tech));
  }
  function prioVisee(gid, tech, asks) {
    const d = demandeDe(asks, gid, tech);
    if (d) return d.lvl > 0 ? d.lvl : null;
    const p = (prio[gid] || {})[tech];
    return p != null ? p : null;
  }
  /* Une écriture qui échoue le dit sur la tuile : le champ est déjà fermé, et
     sans cela le joueur croirait sa priorité posée. Le cas classique est
     l'extension rechargée, dont le contexte n'existe plus. */
  function ecritAsk(e, hote) {
    const echec = err => {
      console.error('Copilote : priorité non enregistrée', err || (chrome.runtime && chrome.runtime.lastError));
      refuse(hote, 'Pas enregistré : recharge la page.');
    };
    try {
      chrome.storage.local.get('prioAsk', v => {
        try {
          // une demande par tuile : la nouvelle remplace l'ancienne
          const l = (Array.isArray(v && v.prioAsk) ? v.prioAsk : [])
            .filter(x => !(x && String(x.gid) === String(e.gid) && String(x.tech) === String(e.tech)));
          l.push(e);
          chrome.storage.local.set({ prioAsk: l }, () => { if (chrome.runtime.lastError) echec(); });
        } catch (err) { echec(err); }
      });
    } catch (err) { echec(err); }
  }
  function poseChamp(hote, t, gid, asks) {
    effaceRefus();
    if (fermeChamp) fermeChamp();
    const connue = prioVisee(gid, t.id, asks);
    const champ = document.createElement('input');
    champ.className = 'cp-prio-champ';
    champ.type = 'text';
    champ.setAttribute('inputmode', 'numeric');
    champ.setAttribute('aria-label', 'Niveau visé pour ' + t.nom);
    champ.value = String(connue != null ? connue : t.niv + 1);
    hote.classList.add('cp-prio-hote');
    hote.appendChild(champ);
    let fini = false;
    const ferme = () => {
      if (fini) return;
      fini = true; champ.remove(); fermeChamp = null;
      hote.classList.remove('cp-prio-hote');
      // la faute de frappe corrigée ne laisse pas son reproche sur la tuile
      effaceRefus();
    };
    fermeChamp = ferme;
    champ.addEventListener('click', e => e.stopPropagation());
    champ.addEventListener('keydown', e => {
      // un script de la page ne valide pas à la place du joueur
      if (!e.isTrusted) return;
      e.stopPropagation();
      if (e.key === 'Escape') { ferme(); return; }
      if (e.key !== 'Enter') return;
      // dans un formulaire, Entrée enverrait la page avec la demande
      e.preventDefault();
      const raw = champ.value.trim();
      /* Un champ vidé ne dit pas la même chose qu'une faute de frappe : le
         premier retire, la seconde se corrige. Le jeu lit en chaîne, et
         `parseInt('12abc')` ferait 12. */
      if (!/^\d*$/.test(raw)) { refuse(hote, 'Un nombre entier, ou rien pour retirer.'); return; }
      /* L'intention se tranche ici, là où le joueur l'a formée : au niveau déjà
         atteint ou au-dessous, c'est un retrait (0) ; le panneau ne le devine pas.
         Un champ vidé vaut Number('') = 0, donc tombe dans ce cas sans branche à lui. */
      const lvl = +raw <= t.niv ? 0 : +raw;
      ferme();
      ecritAsk({ gid, tech: t.id, nom: t.nom, lvl, at: Date.now() }, hote);
    });
    champ.addEventListener('blur', ferme);
    champ.focus();
    champ.select();
  }
  /* Le clic droit sur une tuile pose une priorité. Même délégation que le clic :
     le jeu refait ses listes, un écouteur par tuile mourrait avec elles.
     Deux tuiles possibles : celle du jeu, et la carte de notre peau, qui n'est
     jamais dans une `li.technology` — la carte renvoie à la tuile du jeu, seule
     à dire le niveau. Hors de l'une et de l'autre, l'événement n'est pas touché :
     le menu du navigateur reste l'outil du joueur. */
  document.addEventListener('contextmenu', e => {
    // un geste fabriqué par un script de la page n'écrit rien dans le stockage
    if (!e.isTrusted) return;
    const cible = e.target;
    if (!cible || !cible.closest) return;
    if (cible.classList && cible.classList.contains('cp-prio-champ')) return;
    effaceRefus();
    let hote = cible.closest('li.technology[data-technology]'), li = hote;
    if (!hote) {
      hote = cible.closest('.cp-case[data-technology]');
      /* La valeur vient d'un attribut du DOM, qu'une page de joueurs peut avoir
         écrit : elle entre dans un sélecteur, donc elle est un entier ou rien. */
      const id = hote && hote.dataset.technology;
      if (hote && /^\d+$/.test(id || '')) li = document.querySelector('li.technology[data-technology="' + id + '"]');
    }
    if (!hote || !li) return;
    const t = lireTuile(li, hints[meta('planet-id')] || {});
    /* Deux refus, et la tuile dit lequel : le jeu donne un niveau à des cases
       que le moteur ne modélise pas (Terraformeur, Dock spatial, Silo), et n'en
       donne pas à celles qui se comptent ni aux recherches de forme de vie.
       Le menu du navigateur n'est volé qu'à une tuile qu'on traite. */
    /* `niv` lit aussi le nombre d'un satellite : c'est `compte` qui dit qu'il ne se monte pas. */
    if (t.compte || t.niv == null) { refuse(hote, 'Pas de priorité ici : cette case n\'a pas de niveau.'); return; }
    if (!(OG_BUILD[t.id] || OG_TECH[t.id] || t.id >= 11000)) {
      refuse(hote, 'Le copilote ne gère pas encore cette technologie.'); return;
    }
    /* Sans planète lue, le panneau jetterait la demande — même une recherche,
       qui n'en a pas besoin : il la range par `gid`. On le dit sur place. */
    const gid = meta('planet-id');
    if (!gid) { refuse(hote, 'Planète introuvable sur cette page.'); return; }
    e.preventDefault();
    /* Les demandes déjà postées sont dans le miroir : le panneau en retire dès
       qu'il les a placées, et le miroir suit. */
    poseChamp(hote, t, gid, asks);
  });
  /* L'arrivée d'un script neuf. Il s'annonce avant de peindre, et celui qui
     l'entend se retire : il enlève ce qu'il a posé et cesse de dessiner.
     Sans cela, deux bandes et deux panneaux se répondaient dans la page à
     chaque rechargement de l'extension.
     On s'annonce avant d'écouter, sinon on se retire soi-même. Et on ne
     touche pas à la feuille de style : celle qui est dans la page est déjà
     celle du neuf, qui la repose en arrivant. */
  const ARRIVEE = 'copilote:arrivee';
  document.dispatchEvent(new Event(ARRIVEE));
  document.addEventListener(ARRIVEE, () => {
    if (!vivant) return;
    vivant = false;
    try {
      // la peau se retire par le même chemin que le bouton « page du jeu »
      peauRevelee = true;
      peintPeau();
    } catch (e) {}
    if (laBande) { laBande.remove(); laBande = null; }
    document.documentElement.classList.remove('copilote-large');
    document.documentElement.classList.remove('copilote-lean');
  });

  let bientot = null;
  /* Le panneau de détail — le seul endroit où le jeu écrit le prix d'une case —
     n'arrive pas avec la page : il se charge à part, après. Jusqu'ici son prix
     attendait le battement de cinq secondes pour partir, et un relevé qui ne
     laisse que quatre secondes à une page ne le voyait donc jamais : il
     ouvrait la case et repartait avant qu'elle réponde.
     On part dès que ce panneau change — identifiant ou montants. La signature
     se calcule sur un seul élément, pas sur la page : une secousse ordinaire
     ne coûte donc rien de plus qu'avant. */
  const detSignature = () => {
    const d = document.getElementById('technologydetails');
    if (!d) return '';
    const c = [...d.querySelectorAll('.costs li.resource[data-value]')]
      .map(x => x.dataset.value).join(',');
    return (d.dataset.technologyId || '') + '|' + c;
  };
  let detVu = detSignature();
  new MutationObserver(() => {
    dirty = true;
    const sig = detSignature();
    if (sig !== detVu) { detVu = sig; send(); }
    if (bientot) return;
    bientot = setTimeout(() => { bientot = null; paint(); }, 250);
  }).observe(document.body, { childList: true, subtree: true });
  send(); paint();
  setInterval(() => { send(); paint(); }, 5000);
  /* Passer à l'étape des ressources ne fait que démasquer des champs : rien
     que l'observateur voie, et le battement de cinq secondes laissait le
     joueur devant des cases vides. Tant que la charge attend, on regarde
     plus souvent, puis on cesse. */
  if (chargeEtat === 'attend' || dureeEtat === 'attend' || nombreEtat === 'attend' || vitesseEtat === 'attend') {
    const veille = setInterval(() => {
      if (!vivant || (chargeEtat !== 'attend' && dureeEtat !== 'attend' && nombreEtat !== 'attend' && vitesseEtat !== 'attend')) { clearInterval(veille); return; }
      try { poseCharge(); } catch (e) { chargeEtat = 'erreur'; }
      try { poseDureeExpo(); } catch (e) { dureeEtat = 'erreur'; }
      try { poseVitesse(); } catch (e) { vitesseEtat = 'erreur'; }
      try { poseNombre(); } catch (e) { nombreEtat = 'erreur'; }
      try { demandePrioLivree(); } catch (e) { prioLivEtat = 'erreur'; }
      try { demandeLotLivre(); } catch (e) { lotLivEtat = 'erreur'; }
    }, 400);
  }
})();
