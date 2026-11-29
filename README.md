# Run to Win

Application web progressive (PWA) en français pour préparer ses courses à pied : plan d'entraînement, séances guidées avec annonces vocales, import d'activités et export vers Intervals.icu.

L'application est entièrement statique : aucune donnée n'est envoyée à un serveur, tout reste dans le navigateur (`localStorage`).

## Lancer en local

```bash
python3 -m http.server 8000 --bind 127.0.0.1
```

Puis ouvrir <http://127.0.0.1:8000>.

## Tests

```bash
node --test tests/engine.test.js
```

## Structure

- `index.html`, `manifest.webmanifest`, `sw.js` : coquille PWA et mode hors ligne
- `js/` : moteur d'entraînement, plan, lecteur de séance, imports
- `css/`, `icons/`, `voice/` : styles, icônes et annonces audio
- `tools/make_voice.py` : génération des fichiers audio
