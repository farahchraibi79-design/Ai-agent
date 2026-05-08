# TikTok Clone — Démo

Application de réseau social inspirée de TikTok, construite avec **Next.js 14**, **TypeScript**, **Tailwind CSS** et **Zustand**.

## Fonctionnalités

- Fil "Pour toi" / "Abonnements" en scroll vertical avec snap
- Lecture/pause au tap, double-tap pour liker (animation cœur)
- Boutons d'action latéraux : like, commentaires, enregistrer, partager, suivre
- Panneau de commentaires avec ajout en temps réel
- Page **Explorer** avec recherche, hashtags tendances et grille de vidéos
- **Profils** utilisateurs avec onglets vidéos / j'aime / enregistrées
- **Téléversement** de vidéo avec preview, légende, hashtags, son
- **Messagerie** (DM) et **Boîte de réception** des notifications
- Sidebar desktop + barre d'onglets mobile
- État global (likes, abonnements, commentaires, mute) via Zustand

## Démarrer

```bash
npm install
npm run dev
```

Puis ouvre http://localhost:3000

## Build

```bash
npm run build
npm start
```

## Structure

```
src/
  app/            # App Router (pages)
    page.tsx          # Fil principal
    discover/         # Recherche & tendances
    profile/[username]/
    upload/
    messages/
    inbox/
    following/
  components/     # Sidebar, Feed, VideoCard, CommentsPanel…
  lib/            # Données mock & utilitaires
  store/          # Store Zustand
```

## Notes

- Les vidéos sont des extraits libres de droits (Big Buck Bunny, Sintel…) hébergés par Google.
- Toutes les données sont en mémoire (pas de backend) — un rechargement réinitialise l'état.
