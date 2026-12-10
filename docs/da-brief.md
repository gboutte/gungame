# Brief : direction artistique du Gun Game

Tu travailles sur la **DA (direction artistique)** du jeu, sur la branche `da` (worktree dédié).
Greg va discuter avec toi de ce qu'il veut : commence par lui poser des questions
(ambiance, palette, références, priorités) avant de modifier quoi que ce soit.

## Le jeu

FPS multijoueur de navigateur, mode gun game : 10 armes (pistolet → … → couteau),
chaque kill fait passer à l'arme suivante, le premier kill au couteau gagne. Jusqu'à 8 joueurs.
Style actuel : low-poly coloré, tout généré par code (aucun asset externe), sons en WebAudio.

Stack : Babylon.js 9 (imports profonds `@babylonjs/core/...` pour le tree-shaking),
Colyseus 0.18, Vite, TypeScript. Voir `README.md`.

## Ton périmètre (DA)

- `src/client/world.ts` : rendu de la map (sol en dalles, boîtes fusionnées en un seul mesh, décor extérieur, ciel, brouillard)
- `src/shared/map.ts` : couleurs de la map. **La géométrie (boîtes, positions) sert aussi aux collisions serveur** :
  la changer change le gameplay, à valider avec Greg.
- `src/client/models.ts` : modèles low-poly des armes (boîtes)
- `src/client/avatar.ts` : personnages des autres joueurs, étiquettes de nom
- `src/client/viewmodel.ts` : arme en vue FPS (position, animations)
- `src/client/fx.ts` : tracers, impacts, trous de balles, flash du canon
- `src/client/game.ts` : lumières et ombres (constructeur), FOV
- `src/client/style.css`, `src/client/index.html`, `src/client/hud.ts` : UI (accueil, HUD, menu, podium)
- `src/client/audio.ts` : sons générés
- `src/shared/constants.ts` : `PLAYER_COLORS`

Hors périmètre sauf demande : logique réseau, règles, dégâts et cadences (`weapons.ts`, sauf `color`/`accent`/`sound`), serveur.

## Contraintes

- Ça doit rester fluide sur un PC moyen : fusionner les meshes statiques, partager les matériaux, réutiliser les FX (pools), pas de post-process lourd sans en parler.
- Aucun gros asset sans accord. Si on en ajoute (glTF, textures), viser la légèreté.
- Les hitboxes sont fixes (`BODY_*` / `HEAD_*` dans `constants.ts`) : un nouveau modèle de perso doit garder à peu près ces volumes.
- Vérifier avec `npx tsc -p .` puis `npm run build`.

## Tester

```bash
npm install
npm run dev:server   # :2567
npm run dev:client   # :5173, ouvrir http://localhost:5173
```
En dev, `window.__game` donne accès à l'état du jeu (utile pour les captures).

## Git

Travaille et commite sur la branche `da`. Ne pousse pas sur `master` :
chaque push sur `master` déploie en production (GitHub Actions → CapRover).
