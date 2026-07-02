/**
 * VO3 AI — Proxy Backend Sécurisé
 * Sert le frontend (public/) ET protège la clé API Anthropic côté serveur.
 *
 * Installation :
 *   npm install
 *
 * Configuration :
 *   cp .env.example .env
 *   # puis éditer .env et renseigner ANTHROPIC_API_KEY
 *
 * Lancement :
 *   npm start          (production)
 *   npm run dev         (rechargement auto avec --watch)
 */

'use strict';

require('dotenv').config();
const path        = require('path');
const express      = require('express');
const cors         = require('cors');
const rateLimit    = require('express-rate-limit');

const app  = express();
const PORT = process.env.PORT || 3001;

/* ─── Sécurité de base ────────────────────────────────────
   Le frontend est servi DEPUIS ce même serveur (voir plus bas),
   donc les appels fetch('/api/analyze') sont same-origin et
   n'ont même pas besoin de CORS. On garde CORS uniquement pour
   permettre à un frontend hébergé ailleurs (ex: en dev sur un
   autre port) d'appeler ce backend si besoin.
   ALLOWED_ORIGIN accepte une liste séparée par des virgules,
   ou "*" pour tout autoriser (déconseillé en production). ─── */
const allowedOrigins = (process.env.ALLOWED_ORIGIN || '')
  .split(',')
  .map(o => o.trim())
  .filter(Boolean);

app.use(cors({
  origin(origin, callback) {
    // Requêtes same-origin / outils (curl, Postman) : pas d'en-tête Origin
    if (!origin) return callback(null, true);
    if (allowedOrigins.length === 0 || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    return callback(new Error('Origin non autorisée par CORS'));
  },
  methods: ['GET', 'POST'],
}));

app.use(express.json({ limit: '16kb' }));

/* ─── Rate limiting sur la route IA ───────────────────────
   Évite qu'un abus (script, bot) ne consomme tout le crédit
   de la clé API Anthropic. Ajustable via variables d'env. ─── */
const analyzeLimiter = rateLimit({
  windowMs: Number(process.env.RATE_LIMIT_WINDOW_MS || 60_000),
  max:      Number(process.env.RATE_LIMIT_MAX || 20),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Trop de requêtes, réessayez dans une minute.' },
});

/* ─── Servir le frontend statique (public/) ───────────────
   Avant : index.html était servi par un outil séparé (ex:
   live-server sur le port 5500) pendant que ce backend tournait
   sur le port 3001. Le fetch('/api/analyze') dans app.js est un
   chemin RELATIF : il partait donc chercher /api/analyze sur le
   port 5500 (404 garanti), jamais sur le port 3001 où vit
   réellement la route.
   En servant le frontend ici, tout tourne sur UNE seule origine
   et l'appel relatif '/api/analyze' fonctionne enfin. ─────── */
app.use(express.static(path.join(__dirname, 'public')));

/* ─── Modèles autorisés côté serveur ──────────────────────
   On ne fait JAMAIS confiance au modèle envoyé par le client :
   un client malveillant pourrait demander un modèle plus cher
   pour gonfler la facture. On restreint à une liste blanche et
   on retombe sur un modèle par défaut économique et rapide. ─── */
const ALLOWED_MODELS = new Set([
  'claude-sonnet-5',
  'claude-haiku-4-5-20251001',
]);
const DEFAULT_MODEL = 'claude-sonnet-5';

/* ─── Validation basique du body ─────────────────────────── */
function validateBody(body) {
  if (!body || typeof body !== 'object') return false;
  if (!Array.isArray(body.messages) || body.messages.length === 0) return false;
  if (body.messages.length > 5) return false; // pas besoin d'un long historique ici
  for (const m of body.messages) {
    if (!m || (m.role !== 'user' && m.role !== 'assistant')) return false;
    if (typeof m.content !== 'string' || m.content.length === 0 || m.content.length > 4000) return false;
  }
  if (body.system !== undefined && typeof body.system !== 'string') return false;
  if (body.system && body.system.length > 4000) return false;
  return true;
}

/* ─── Route proxy IA ──────────────────────────────────────── */
app.post('/api/analyze', analyzeLimiter, async (req, res) => {
  if (!validateBody(req.body)) {
    return res.status(400).json({ error: 'Corps de requête invalide.' });
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    console.error('ANTHROPIC_API_KEY manquante dans .env');
    return res.status(500).json({ error: 'Configuration serveur incomplète.' });
  }

  const requestedModel = ALLOWED_MODELS.has(req.body.model) ? req.body.model : DEFAULT_MODEL;

  try {
    // max_tokens forcé et plafonné pour éviter les abus / factures surprises
    const safeBody = {
      model:      requestedModel,
      max_tokens: Math.min(Number(req.body.max_tokens) || 200, 200),
      system:     req.body.system,
      messages:   req.body.messages,
    };

    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method:  'POST',
      headers: {
        'Content-Type':      'application/json',
        'x-api-key':         apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify(safeBody),
    });

    if (!response.ok) {
      const err = await response.text();
      console.error('Erreur Anthropic API:', response.status, err);
      return res.status(response.status).json({ error: 'Erreur API distante.' });
    }

    const data = await response.json();
    res.json(data);

  } catch (err) {
    console.error('Erreur proxy:', err);
    res.status(502).json({ error: 'Proxy indisponible, réessayez.' });
  }
});

/* ─── Health check ───────────────────────────────────────── */
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    apiKeyConfigured: Boolean(process.env.ANTHROPIC_API_KEY),
    timestamp: new Date().toISOString(),
  });
});

/* ─── Fallback SPA : toute route inconnue renvoie index.html ─── */
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

/* ─── Gestion des erreurs globales ───────────────────────── */
app.use((err, _req, res, _next) => {
  console.error('Erreur non gérée:', err.message);
  res.status(500).json({ error: 'Erreur serveur interne.' });
});

app.listen(PORT, () => {
  console.log(`✅  VO3 AI démarré sur http://localhost:${PORT}`);
  console.log(`   Clé API Anthropic : ${process.env.ANTHROPIC_API_KEY ? '✓ chargée' : '✗ MANQUANTE (voir .env)'}`);
  console.log(`   Frontend servi depuis : ${path.join(__dirname, 'public')}`);
});
