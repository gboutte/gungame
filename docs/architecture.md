# Architecture : où brancher quoi

Ce document dit ce que le code ne dit pas tout seul : les invariants à tenir et les endroits à modifier
ensemble. Pour le détail, lire les fichiers cités.

## Les trois dossiers

- `src/shared` : tout ce qui doit donner **le même résultat** des deux côtés (constantes, armes, carte,
  physique, mouvement, trajectoire de grenade, paramètres, protocole). Code pur : ni Babylon, ni Colyseus,
  ni DOM, ni `Math.random()` dans une simulation partagée.
- `src/server` : la room `arena` (`GunGameRoom.ts`), l'état synchronisé (`state.ts`), le serveur HTTP.
- `src/client` : rendu, entrées, prédiction, interpolation, HUD, sons.

## Qui décide de quoi

| Sujet | Client | Serveur |
|---|---|---|
| Déplacement | simule (`stepMove`) et envoie sa position à 30 Hz | vérifie vitesse, montée, murs ; sinon renvoie `correct` |
| Tir | envoie origine, directions et l'instant vu | refait les rayons sur les positions passées (compensation de lag), applique les dégâts |

**Temps de salle** : `state.t` (ms depuis la création de la salle) est posé juste avant chaque envoi d'état
(`onBeforePatch`), au moment où le serveur range les positions dans son historique. Le client date les
positions des autres avec ce temps, pas avec leur heure d'arrivée (`Game.onStateTime`, `roomNow`), les
dessine `INTERP_DELAY_MS` en arrière, et envoie avec chaque tir le temps de salle qu'il affichait. Le serveur
interpole entre les deux états qui l'encadrent (`snapshotAt`), avec la même règle que le client : il
retrouve exactement ce que le tireur voyait, quel que soit le jitter.
| Effets du tir | affiche tout de suite ses propres impacts, à titre cosmétique | diffuse `shot` aux autres |
| Munitions, cadence | compte pour l'affichage | recompte et refuse ce qui dépasse |
| Vie, kills, arme, fin de partie | lit l'état | seul à écrire |

Conséquence : une règle de mouvement ou une trajectoire vit dans `src/shared` et sert aux deux. Quand une
vitesse, un saut ou une glissade change, les seuils de `handleInput` suivent (`maxHorizSpeed`,
`jumpVelocity`), sinon les joueurs sont corrigés en boucle (effet élastique, visible dans F1 → corrections).

## État ou message

- **État** (`state.ts`, schéma Colyseus) : ce qui dure et qu'un joueur arrivant en cours de partie doit
  connaître. Types les plus petits possibles. Pour une durée, un horodatage de fin (`endsAt`, `nadeAt`,
  `restartAt`), que le client compare à `serverNow()`.
- **Message** (`protocol.ts`) : ce qui arrive une fois (tir, kill, explosion, toast). Chaque charge utile a
  son interface dans `protocol.ts`, utilisée des deux côtés avec `satisfies`.
- Données propres au serveur et jamais affichées (munitions réelles, dernier tir, statistiques) : dans
  `Runtime`, hors du schéma.

## Recettes

**Nouveau message client → serveur**
1. Interface dans `protocol.ts`.
2. Handler dans `GunGameRoom.onCreate`, qui commence par : joueur vivant, `life` identique, types vérifiés
   (`isNum`), fréquence limitée, valeurs bornées. Modèle : `handleThrow`.
3. Origine d'un tir ou d'un lancer : recalée sur la position serveur si elle s'en écarte de plus de 1,6 m.

**Nouvelle arme ou réglage d'arme** : `shared/weapons.ts` (statistiques), `client/models.ts` (modèle),
`client/hud.ts` (`CROSSHAIR`), `client/viewmodel.ts` (`SUPPORT`). L'ordre du tableau `WEAPONS` est
référencé par index dans l'état : ajouter à la fin.

**Nouveau paramètre de partie** (choisi à la création ou dans F2) : `shared/settings.ts`
(`GameSettings`, `DEFAULT_SETTINGS`, `sanitizeSettings`, `settingsSummary`) puis `client/settingsForm.ts`.
Le serveur le lit dans `this.cfg`, le client dans `this.cfg` de `Game`.

**Trampoline sur une carte** : `MapDef.pads` (position, hauteur atteinte), une boîte de collision et un décor
`pad` de mêmes dimensions. `stepMove` propulse le joueur ; le serveur autorise la montée seulement autour d'un
trampoline (`padUntil` dans `handleInput`). Vérification : `scripts/test-trampolines.ts`.

**Trou dans un mur** : `MapBuilder.carve(min, max)`, appelé après tout le reste de la carte.

**Nouveau paramètre de déplacement réglable en direct** : `shared/movement.ts` (`MoveParams`,
`DEFAULT_MOVE`, `MOVE_LIMITS`) et `MoveSettings` dans `state.ts`. Le menu F2 se construit à partir de
`MOVE_LIMITS`.

**Nouveau réglage joueur** (sensibilité, FOV, viseur…) : interface `Settings` de `client/game.ts`, valeur
par défaut et contrôle dans `client/main.ts`, stockage dans `localStorage` sous `gungame.settings`.
Il s'applique à chaud par `Game.applySettings`.

**Musique de fond** : `client/music.ts`, chargé à la demande par `main.ts` au premier clic ou à la première
touche (jamais au chargement de la page). Un seul morceau, en boucle au lobby comme en partie : deux lecteurs
`<audio>` du même fichier, fondus sur une mesure au point de boucle. Le réglage `music` (0 à 1) est appliqué
par `main.ts`, pas par `Game`. Les effets forts appellent `Sfx.onLoud`, qui baisse la musique un instant.
Changer de morceau : fichier Ogg/Opus à -20 LUFS dans `assets/music`, durée en mesures entières (`LOOP_S`
= une mesure), licence CC0 notée dans `assets/CREDITS.md`.

**Sons d'armes** : `gunsounds.ts` (chunk à part, chargé au premier geste) décode les fichiers de
`assets/sounds/weapons/`, un par son, aux noms fixes décrits dans le `README.md` de ce dossier (remplaçables
sans code). Un son sans fichier lisible vient de `assets/sounds/guns.ogg` (jeu CC0 intégré), sinon de la
synthèse de `Sfx`. Niveau par arme et couches mécaniques : `GUN_SPECS`. Une nouvelle arme = ses fichiers
`<id>.ogg` + une entrée `GUN_SPECS`. Page d'écoute hors production : `sounds.html`.

**Collision entre joueurs** : `shared/playerCollision.ts`. Chaque client écarte son propre joueur des
autres juste après `stepMove` (`collidePlayers`), contre une position estimée des autres (`leadPosition`) ;
le serveur ne refuse que l'entrée dans un joueur immobile (`entersPlayer` dans `handleInput`). Réglages
`pc*` dans `MoveParams` (F2 → Physique). Ne sont pas solides : morts, spectateurs, joueurs sous protection
de réapparition. `npx tsx scripts/test-player-collision.ts` rejoue les cas, avec latence simulée.

**Fonction expérimentale** : derrière un drapeau, `shared/features.ts` + `server/features.ts`
(`FEATURE_<NOM>=1`), éteint par défaut, et documenté dans le tableau du `README.md`.

**Nouvel effet visuel** : dans `client/fx.ts` ou sur son modèle (pool créé au démarrage, plafond, matériau
partagé). Voir `docs/perf-guidelines.md`.

**Visite** (`/?visite`) : une deuxième room Colyseus, `VISIT_ROOM` (`shared/constants.ts`), même classe
`GunGameRoom`. Le client y entre par `joinOrCreate`, donc tout le monde se retrouve dans la même, sans limite
de joueurs ; elle n'apparaît pas dans la liste des parties. Le serveur la reconnaît à `this.roomName`, jamais
à une option du client, et pose `state.visit`. En visite : carte `VISIT_MAP_ID` et réglages `VISIT_SETTINGS`
(jour, temps clair, pas de chrono ; cette carte est hors de `MAP_LIST`, `getMap` la trouve dans `HIDDEN_MAPS`), apparition à `MapDef.entrance` (`pickSpawn`), messages d'armes et F2
ignorés, pas de propriétaire. Le client lit `state.visit` : pas d'arme en main ni sur les autres
(`Avatar.unarmed`), pas de tir, ATH réduit (`#hud.visit`). Une carte visitable doit définir `entrance`.

**Météo et heure** : deux paramètres de partie (`settings.weather`, `settings.time`, ids et tirages dans
`shared/weather.ts`), « Aléatoire » par défaut. Comme pour la carte, le réglage n'est pas ce qui est joué : le
serveur tire et pose `state.weather` et `state.amb` (`GunGameRoom.applySky`, `restartMatch`), le client les suit
à chaque image dans `Game.syncSky` (ne fait quelque chose qu'au changement). Météo aléatoire : tirée à chaque
partie dans `MAP_WEATHERS[carte]` ; heure aléatoire : tirée de l'id de la room, puis à chaque changement de
carte (`state.nextAmb` pendant l'écran de fin, pour le monde construit d'avance). Un changement de météo ou
d'heure seul (F2) s'applique sans relancer la partie ni reconstruire l'arène : `World.setAmbiance` refait le
ciel, les lampes et la teinte du décor ; la météo (`client/weather.ts`, chunk chargé à la demande, données
pures dans `WEATHERS` comme `AMBIANCES`) ne crée que deux meshes et modifie des valeurs existantes
(brouillard, lumières, `shadows.darkness`, `worldMat`). Après un `applyAmbiance`, rappeler
`weather.setAmbiance(amb)`. `?weather=` et `?amb=` forcent l'affichage sur ce client seulement (tests, aussi
dans `lab.html?scene`). Tests : `scripts/test-weather.ts`, `scripts/test-weather-browser.mjs`.

**Élément de HUD** : nœud dans `index.html`, style dans `style.css`, méthode dans `Hud` qui passe par
`changed()` pour n'écrire dans le DOM que si la valeur a changé. Tout texte venant d'un joueur passe par `esc()`.

**Trouver les autres** : tout est côté client, sans message réseau. `client/compass.ts` (boussole, réglage de
partie `compass`) reçoit les tirs adverses par `remoteShot` et l'ennemi le plus proche après `QUIET_MS` sans
combat (`Game.lastFightAt`). Les pas adverses (`Game.remoteStep`) sont actifs dans toutes les parties. Une
nouvelle façon d'attaquer remet `lastFightAt` à jour.

## Invariants qui cassent en silence

- **La carte** (`shared/map.ts`) sert à la fois au rendu, aux collisions et aux rayons du serveur. Changer
  une boîte change le gameplay : à valider avec Greg.
- **Carte en jeu ≠ réglage.** `settings.map` peut valoir `MAP_RANDOM` (« Aléatoire ») ; la carte réellement
  jouée est `state.mapId`, posée par `GunGameRoom.useMap` (seul endroit qui la change : à la création, au
  début d'une partie en mode aléatoire, ou quand F2 change la carte). `state.mapSeq` compte ces changements.
  Le serveur lit `this.map`, le client `state.mapId` (`Game.syncMap` : physique partagée, monde reconstruit,
  podium replacé). Ne jamais déduire la carte de `cfg.map`. Test : `scripts/test-random-map.ts`.
  En mode aléatoire, la carte suivante est tirée dès la fin de la partie (`state.nextMapId`, vide le reste du
  temps) : le client construit son monde caché pendant l'écran de fin, quelques millisecondes par image
  (`Game.prebuild`, `buildWorldSteps`), et la relance ne fait qu'échanger les deux mondes. Un changement de
  carte sans écran de fin (F2) reconstruit sur place. Les pièces d'un monde (boîtes avant fusion) n'ont pas de
  tampons GPU : ne jamais les afficher.
- **Les hitboxes** (`BODY_*`, `HEAD_*`, `CROUCH_DROP`) sont fixes ; un modèle de personnage s'y ajuste.
- **`life`** : compteur de réapparitions. Tout message du client le porte, et le serveur ignore ceux d'une
  vie précédente.
- **Temps** : `Date.now()` côté serveur, `serverNow()` côté client (décalage estimé par ping/pong).
  `performance.now()` sert uniquement aux durées locales.
- **Une partie = une scène et un moteur.** « Quitter » détruit la scène sans recharger la page : tout cache
  au niveau d'un module (modèles, matériaux, textures) est indexé par scène ou vidé quand elle change.
- **Babylon s'importe par chemin profond** (`@babylonjs/core/Meshes/mesh`) pour que le bundle ne prenne
  que le nécessaire ; ce qui est lourd et optionnel passe par `import()`.
- **Reconnexion** : une connexion perdue sans « Quitter » passe par `onDrop`. Le `Player` et son `Runtime`
  restent en place pendant `RECONNECT_GRACE_S` (même identifiant de session au retour), le corps reste dans le
  monde `RECONNECT_BODY_S` puis le joueur est parqué (`away = true`, `alive = false`). Toute boucle qui fait
  réapparaître, cible ou classe « les joueurs présents » tient compte de `away`. Côté client, le jeton de
  reconnexion est gardé par `main.ts` (`gungame.seat`, `gungame.seats`). Tests : `scripts/test-reconnect*.mjs`.
- **Mode « Une seule arme »** (`ladder: "only"`, `isOnlyWeapon(cfg)`) : le parcours ne contient qu'une arme et
  tout le monde reste au niveau 0 ; on gagne à `killTarget` kills. Tout code qui lit « dernière arme » par
  `level === ladder.length - 1` (victoire, arme dorée, effets, toasts) exclut ce mode.
- **Tenue et couleur** : `Player.outfit` (index dans `KINDS` de `client/avatar.ts`, `OUTFIT_COUNT`) et
  `Player.color` (index dans `PLAYER_COLORS`) sont deux choix du joueur, indépendants. Le client les garde dans
  `localStorage` (`gungame.look`), les envoie à l'entrée (`JoinOptions`) et en partie (message `look`, menu
  pause). Le serveur refuse une couleur portée par un autre joueur (les mannequins ne comptent pas) : à l'entrée
  il donne la première libre. Un changement demandé par un joueur en vie attend sa prochaine réapparition, sauf s'il n'a ni bougé
  ni attaqué depuis son apparition (`Runtime.fresh`, écran « Prêt ? »)
  (`Runtime.pendingLook`, appliqué dans `spawn`, couleur revérifiée à ce moment). Quand l'un des deux change, `Game.redress` reconstruit le personnage.
- **Tenue avec son propre squelette** (Bastien, Théophile : `retarget: true` dans `KINDS`) : le modèle n'a aucun clip. Au
  chargement, `client/retarget.ts` lui recalcule ceux du kit (mêmes noms) et renomme ses os comme ceux du kit
  (`Torso`, `UpperArm.R`, `Index1.R`…), donc `avatar.ts`, `podium.ts` et le lab n'ont rien de particulier à
  faire. Une rotation écrite pour un os du kit passe par `Kit.frames` (voir le bras levé du podium). Le fichier
  se prépare avec `scripts/prep-avatar.mjs <nom> <export.glb>` (une entrée par avatar dans `AVATARS` : noms
  d'os, T-pose, partie teintée) ; la matière nommée dans `KINDS` est celle qui prend la couleur. Marche à
  suivre complète : `docs/avatars.md`.
- **Mannequins** : ce sont des `Player` avec `dummy = true`, sans client. Toute boucle sur les joueurs qui
  envoie un message ou classe les joueurs en tient compte.
