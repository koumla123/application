# VO3 AI — Plateforme de génération vidéo IA (démo)

Application web complète : frontend statique + backend Express qui sert de
proxy sécurisé vers l'API Anthropic.

## Structure du projet

```
vo3-ai/
├── server.js          # Backend Express : sert le frontend + proxy /api/analyze
├── package.json
├── .env.example        # Modèle de configuration (copier en .env)
├── .gitignore
└── public/              # Frontend statique
    ├── index.html
    ├── app.js
    └── style.css
```

Avant, le frontend (`index.html`) était pensé pour tourner sur un serveur
séparé (ex. Live Server, port 5500) pendant que `server.js` tournait sur le
port 3001. Comme `app.js` appelle `fetch('/api/analyze')` avec un chemin
**relatif**, cet appel partait chercher la route sur le port 5500 où elle
n'existe pas → 404 garanti. Le frontend est maintenant déplacé dans
`public/` et servi directement par `server.js`, donc tout tourne sur une
seule origine et l'appel fonctionne.

## Installation

```bash
npm install
cp .env.example .env
```

Puis ouvrez `.env` et renseignez votre clé API Anthropic :

```
ANTHROPIC_API_KEY=sk-ant-votre-vraie-clé
```

(Clé disponible sur https://console.anthropic.com/settings/keys)

## Lancement

```bash
npm start        # production
npm run dev       # avec rechargement auto à chaque modification
```

Puis ouvrez **http://localhost:3001**.

## Fonctionnalités

- **Studio Texte → Vidéo** : décrivez une scène, l'appli sélectionne la
  vidéo correspondante dans une bibliothèque intégrée (correspondance par
  mots-clés + moteur sémantique local, tout fonctionne sans clé API).
- **Analyse IA d'histoires longues** : si le texte fait plus de 10 mots,
  l'app appelle `/api/analyze`, qui interroge Claude côté serveur (clé
  API jamais exposée au navigateur) pour identifier la scène la plus
  pertinente. Si le backend ou la clé API n'est pas disponible, l'appli
  retombe automatiquement sur le moteur sémantique local — **rien n'est
  bloquant**.
- **Base de données de projets** : sauvegarde locale (`localStorage`),
  recherche, suppression, export JSON.
- **Agent conversationnel Vovoo** : chat qui redirige vers le studio.
- **Galerie mondiale** avec filtres par catégorie.
- **8 langues** (FR/EN/ES/DE/PT/AR/ZH/JA), détection RTL pour l'arabe.
- **Export MP4** des vidéos générées (téléchargement via blob, contourne
  les limites CORS des CDN vidéo).

L'app est **entièrement utilisable sans clé API** : la seule fonctionnalité
qui en dépend est l'analyse IA des histoires longues, qui a un repli
automatique. C'est volontaire, pour que la démo reste fonctionnelle même
sans configuration serveur.

## Sécurité du backend

- La clé `ANTHROPIC_API_KEY` ne quitte jamais le serveur.
- Le modèle et `max_tokens` envoyés par le client sont ignorés/plafonnés
  côté serveur (liste blanche de modèles, `max_tokens` ≤ 200) pour éviter
  tout abus de la clé API.
- Rate limiting sur `/api/analyze` (20 requêtes/minute par défaut,
  ajustable via `.env`).
- Validation stricte du corps de requête (rôles, longueur des messages).

## Remarque sur `API.js`

Le fichier fourni `API.js` contenait une clé publique (anon key) Supabase,
mais elle n'était référencée nulle part dans `index.html` ou `app.js` — le
projet n'utilise pas Supabase. Elle a donc été volontairement laissée de
côté pour garder une base de code cohérente et fonctionnelle. Si vous
souhaitez remplacer le `localStorage` par une vraie base de données
partagée (persistance multi-appareils), je peux câbler Supabase (tables
`projects`, requêtes CRUD, auth) — dites-le-moi et je l'intègre.
