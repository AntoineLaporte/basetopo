# BASE Topo

La carte des exits BASE en application web installable (PWA) : carte relief et satellite, recherche et filtres,
autour de moi, topos lisibles hors ligne, météo à l'altitude de l'exit (Open-Meteo), favoris, listes, notes, profils laser et photos personnels.

Un seul Worker Cloudflare :
- sert l'application (dossier `public/`) ;
- `GET /api/exits` : relit la carte Google My Maps publique « Liste des exits en France et dans le monde »
  (au plus toutes les 12 h), la convertit et la fournit à l'app, qui se met à jour toute seule ;
- `GET /topo?u=…` : relaie les topos de base-jump.org et aesbase (cache 7 jours) ; avec `&format=html`, la page mise en forme par le wiki, affichée dans la fiche.

- `GET /topo?u=…&format=html&lang=en` : la même page traduite automatiquement (Workers AI, modèle m2m100, binding `AI` dans `wrangler.jsonc`), mise en cache 7 jours.

L'interface existe en français et en anglais (Réglages > Langue) ; les textes sont dans `public/js/i18n.js`.

Aucune donnée personnelle n'est envoyée au serveur : la couche personnelle reste dans le navigateur de chaque utilisateur.

## Structure

- `public/` : l'application (aucune compilation nécessaire). Leaflet et les polices sont inclus, sans appel à Google Fonts.
- `public/data/exits.json` : copie de la base intégrée à l'app, utilisée hors ligne et si la carte Google ne répond pas.
- `worker/index.js` : le Worker. `worker/kml.js` : la conversion KML vers la base compacte.
- `scripts/build-data.mjs` : régénère `public/data/exits.json` depuis un export KML.
- `tests/` : tests automatiques (conversion, relais des topos, mise à jour de la base).

## Mise en ligne (Cloudflare, même méthode que le site MYOG Base)

1. Crée un dépôt GitHub **privé** `basetopo` et envoie-y tout le contenu de ce dossier.
2. Cloudflare : Workers & Pages, Create, Import a repository, choisis `basetopo`.
3. Build command : laisser vide. Deploy command : `npx wrangler deploy`.
4. L'app est en ligne sur `https://basetopo.<ton-compte>.workers.dev`. Chaque envoi sur `main` redéploie.
5. Plus tard : onglet Domains du Worker, Add Custom Domain, `basetopo.app`.

## Publier une nouvelle version

Change `VERSION` en haut de `public/sw.js`, sinon les téléphones garderont l'ancienne version plus longtemps.
Si tu modifies `worker/kml.js`, augmente aussi `KML_FORMAT` dans `worker/index.js`, sinon le Worker sert encore jusqu'à 12 h la base convertie par l'ancien code.
Pour rafraîchir la copie intégrée de la base : exporte le KML de la carte puis `npm run data -- chemin/vers/export.kml`.

## Sur ton ordinateur (facultatif)

```bash
npm install
npm test
npm run dev     # http://localhost:8787
```
