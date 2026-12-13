// Séances de réglage : quelques minutes pour vérifier le son, l'écran éteint, le GPS, le cardio, la montre.
// Elles ne sont jamais enregistrées comme entraînement : aucun effet sur le plan, la charge ou les prévisions.
(function (global) {
  'use strict';
  const W = (label, d) => ({ k: 'walk', label, d });
  const R = (label, d) => ({ k: 'run', label, d });
  const EASY = { zone: [1, 2], rpe: [2, 3] };

  const LIST = [
    {
      id: 'son', title: 'Son et écouteurs', where: 'Tous', what: 'Assis ou en marchant.',
      segments: [W('Marche tranquille', 45), W('Marche active', 45), W('Marche tranquille', 30)],
      check: [
        'La voix annonce « Début de séance » puis le segment : règle le volume pour l\'entendre en marchant dans la rue.',
        'Écouteurs Bluetooth : le son sort bien des écouteurs, pas du haut-parleur.',
        'À chaque changement : 3 bips courts puis un bip long.',
        'Avec de la musique : sur iPhone, la piste de séance coupe la musique (limite d\'iOS). À savoir avant de partir.',
      ],
    },
    {
      id: 'bips', title: 'Bips et timing des changements', where: 'Tous', what: 'Assis ou en marchant, avec un chrono à côté si tu veux comparer.',
      segments: [W('Marche', 20), R('Course', 20), W('Marche', 20), R('Course', 20), W('Marche', 20), R('Course', 20), W('Marche tranquille', 60)],
      targets: [null, null, null, null, null, null, EASY],
      check: [
        'Les 3 bips courts tombent à 3, 2, 1 secondes de la fin du segment, le bip long pile au changement.',
        'La voix annonce « Répétition 1 sur 3 », puis « 2 sur 3 », puis « Dernière répétition ».',
        'Dernier segment (1 min) : annonce de la cible (allure libre, zone 2, effort 3 sur 10), puis « Séance terminée ».',
        'L\'écran affiche le bon segment et le bon temps restant.',
      ],
    },
    {
      id: 'ecran', title: 'Écran verrouillé (iPhone)', where: 'iPhone', what: 'Démarre, verrouille l\'écran tout de suite, téléphone en poche.',
      segments: [W('Marche active', 120), W('Marche tranquille', 120)],
      check: [
        'Écran verrouillé, la voix continue : « Mi-parcours », « Plus qu\'une minute », « Dans dix secondes », changement à 2:00, fin à 4:00.',
        'Le titre de la séance apparaît sur l\'écran verrouillé (lecteur audio).',
        'En déverrouillant, l\'appli affiche le bon segment et le bon temps.',
        'Si rien ne sort après une réouverture depuis l\'icône (bug iOS connu) : ferme l\'appli par balayage, relance, et refais ce test.',
      ],
    },
    {
      id: 'controles', title: 'Pause et reprise écran verrouillé', where: 'iPhone et Android', what: 'Démarre, verrouille l\'écran.',
      segments: [W('Marche tranquille', 90), W('Marche active', 90)],
      check: [
        'Mets en pause depuis l\'écran verrouillé, le centre de contrôle ou le bouton des écouteurs. Attends 20 s, puis reprends.',
        'La séance reprend exactement où elle était : le temps restant n\'a pas avancé pendant la pause.',
        '« Piste suivante » (écouteurs ou écran verrouillé) passe au segment suivant.',
        'Sur Android : pause et reprise depuis la notification de séance.',
      ],
    },
    {
      id: 'android', title: 'Android : séance écran éteint', where: 'Appli Android', what: 'Démarre, éteins l\'écran, téléphone en poche.',
      segments: [W('Marche active', 120), W('Marche tranquille', 120)],
      check: [
        'Une notification « Run to Win » reste affichée pendant toute la séance (segment, temps, distance).',
        'Écran éteint, la voix continue et la musique baisse pendant les annonces au lieu de s\'arrêter.',
        'En rallumant après 4 min, la séance est terminée à l\'heure : Android ne l\'a pas coupée.',
        'Si la séance s\'arrête écran éteint : autorise « Optimisation de batterie : non optimisée » pour Run to Win.',
      ],
    },
    {
      id: 'gps', title: 'GPS et distance', where: 'Tous (iPhone : écran allumé)', what: 'Dehors, en marchant 5 min, montre lancée en même temps.',
      gps: true,
      segments: [W('Marche active', 300)],
      check: [
        'La distance apparaît et augmente après 20 à 60 s (le temps que le GPS trouve sa position).',
        'Au bout de 5 min, compare avec la montre : un écart de 5 à 10 % est normal.',
        'iPhone : le GPS du téléphone s\'arrête écran verrouillé (limite de Safari) ; c\'est la montre qui fait foi.',
        'Android : la distance continue écran éteint.',
      ],
    },
    {
      id: 'cardio', title: 'Cardio de la montre (Bluetooth)', where: 'Appli Android', what: 'Active la diffusion du cardio sur la montre (Amazfit : « Heart Rate Push » dans les réglages), ou porte une ceinture cardio.',
      segments: [W('Marche tranquille', 90), W('Marche active', 90)],
      check: [
        'Le cardio en bpm s\'affiche dans le lecteur en moins de 30 s.',
        'La valeur suit celle de la montre (à ±3 bpm).',
        'iPhone : le cardio en direct n\'est pas possible dans une appli web ; ta montre l\'enregistre, importe son fichier après tes vraies séances.',
      ],
    },
    {
      id: 'montre', title: 'Envoi d\'une séance à la montre', where: 'Garmin ou Amazfit', what: 'Pas de lecture audio : on envoie une mini-séance de 4 min à la montre et on la lance depuis la montre.',
      noPlay: true,
      segments: [W('Marche', 60), R('Course', 30), W('Marche', 60), R('Course', 30), W('Marche', 60)],
      targets: [EASY, EASY, EASY, EASY, EASY],
      check: [
        'Garmin : « Fichier FIT » puis Garmin Connect › Entraînements › Importer, puis envoi à la montre.',
        'Amazfit : « Envoyer à Intervals.icu » (clé API dans l\'onglet Montre), puis synchronisation dans Zepp.',
        'Sur la montre : les 5 étapes apparaissent, la montre vibre ou bipe à chaque changement.',
        'Supprime ensuite la séance de test de Garmin Connect ou Intervals.icu : elle n\'a aucun effet sur l\'appli.',
      ],
    },
  ];

  const total = (def) => def.segments.reduce((a, g) => a + g.d, 0);
  function session(def, date) {
    return {
      id: 'reglage-' + def.id, reglage: true, date, type: 'easy', role: 'reglage',
      title: 'Test : ' + def.title, desc: 'Séance de réglage, sans effet sur l\'entraînement.',
      segments: def.segments.map((g) => Object.assign({}, g)),
      targets: def.targets ? def.targets.slice() : def.segments.map(() => null),
      plannedMin: Math.round(total(def) / 60),
    };
  }

  global.Reglages = { LIST, session, total, find: (id) => LIST.find((d) => d.id === id || 'reglage-' + d.id === id) };
})(typeof window !== 'undefined' ? window : globalThis);
