# Gun Game

FPS multijoueur pour navigateur. Babylon.js côté client, Colyseus (serveur maître du jeu) côté serveur.
10 armes : chaque kill fait passer à l'arme suivante, et le premier à tuer au couteau gagne.

## Dev

```bash
npm install
npm run dev:server   # Colyseus sur :2567 (rechargement auto)
npm run dev:client   # Vite sur :5173
```

`?debug` dans l'URL expose `window.__game` (toujours exposé en dev).

## Prod / CapRover

```bash
npm run build && npm start   # sert le client + le jeu sur $PORT (2567 par défaut)
```

CapRover : créer une app, **cocher « Websocket Support »**, port HTTP du conteneur = 80,
puis `caprover deploy` (le `captain-definition` pointe vers le `Dockerfile`).
Une seule instance par app : les salons sont en mémoire.

### Feature flags

Désactivés par défaut, activés par variable d'environnement sur le serveur (CapRover : « App Configs » → « Environmental Variables ») :

| Variable | Effet |
| --- | --- |
| `FEATURE_FAAAH=1` | Affiche l'option « Mode faaah » (création de partie + F2), décochée par défaut |

## Structure

- `src/shared` : constantes, armes, map (boîtes AABB), physique et raycasts communs au client et au serveur
- `src/server` : room `arena` (validation des déplacements et des tirs, compensation de lag, progression des armes)
- `src/client` : rendu Babylon, prédiction locale, interpolation des autres joueurs, HUD, sons générés en WebAudio
