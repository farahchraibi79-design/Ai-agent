# 🎬 VibeClip — réseau social de vidéos courtes

Application de réseau social inspirée de TikTok : flux vertical plein écran, likes, commentaires, abonnements, profils, recherche, tendances et publication de contenus (vidéos ou visuels animés).

## 🚀 Démarrage rapide

```bash
npm install
npm start
```

Puis ouvre **http://localhost:3000**.

Aucune base de données à installer : les données sont persistées dans `data/data.json` et les vidéos envoyées dans `uploads/`.

### Comptes de démonstration

L'application est livrée avec 8 créateurs et 12 publications de démonstration. Tous les comptes utilisent le mot de passe **`demo1234`** :

`lea.danse` · `chef.karim` · `maxgaming` · `yoga.avec.emma` · `turbo.thomas` · `lisa.voyage` · `drole.de.dave` · `nina.beats`

Tu peux aussi créer ton propre compte depuis l'écran de connexion.

## ✨ Fonctionnalités

- **Flux vertical** type TikTok avec défilement par balayage (scroll-snap) et deux onglets : *Pour toi* (classement par engagement pondéré et récence) et *Abonnements*
- **Lecture automatique** des vidéos à l'entrée dans le viewport (IntersectionObserver), pause à la sortie
- **Likes** avec double-tap et cœur animé 💖
- **Commentaires** dans un panneau coulissant, avec like de commentaires
- **Partage** (Web Share API ou copie du lien) et compteur de vues
- **Abonnements** : suis/désabonne-toi des créateurs depuis le flux, les profils ou la recherche
- **Profils** : statistiques (abonnés, abonnements, j'aime cumulés), grille des publications, édition du profil
- **Découvrir** : hashtags en tendance (pondérés par l'engagement), créateurs populaires, recherche de comptes et de vidéos
- **Activité** : notifications de likes, commentaires et nouveaux abonnés
- **Création de contenu** :
  - 📹 upload de vraies vidéos (mp4/webm/mov, 60 Mo max)
  - 🎨 « visuels animés » (dégradé + emoji + animation) pour créer du contenu sans caméra
  - hashtags cliquables extraits automatiquement de la description, choix de la musique
- **Authentification** : inscription/connexion avec jetons signés (HMAC) et mots de passe hachés (scrypt)

## 🧱 Architecture

```
server/
  index.js   # API Express (auth, flux, publications, commentaires, follows, recherche…)
  auth.js    # hachage scrypt, jetons HMAC, middlewares d'authentification
  db.js      # persistance JSON + données de démonstration
public/
  index.html # coquille de l'application (SPA)
  css/style.css
  js/app.js  # logique du client (rendu, navigation, appels API)
data/        # data.json + clé secrète (générés au premier lancement, non versionnés)
uploads/     # vidéos envoyées (non versionnées)
```

Une seule dépendance : **Express**. Pas d'étape de build, pas de compilation native.

## 🔌 API principale

| Méthode | Route | Description |
|---|---|---|
| POST | `/api/auth/register` / `/api/auth/login` | Inscription / connexion (retourne un jeton) |
| GET | `/api/feed?tab=foryou\|following` | Flux « Pour toi » ou « Abonnements » |
| POST | `/api/upload` | Envoi d'une vidéo (corps brut `video/*`) |
| POST | `/api/posts` | Créer une publication (vidéo ou visuel) |
| POST | `/api/posts/:id/like` · `/view` · `/share` | Interactions |
| GET/POST | `/api/posts/:id/comments` | Lire / ajouter des commentaires |
| POST | `/api/users/:id/follow` | S'abonner / se désabonner |
| GET | `/api/users/:id` | Profil + publications |
| GET | `/api/search?q=` · `/api/trending` | Recherche et tendances |
| GET | `/api/activity` | Notifications (likes, commentaires, abonnés) |

## ⚠️ Limites connues

Projet de démonstration : persistance sur fichier JSON (non adaptée à une forte charge), pas de transcodage vidéo ni de génération de miniatures, jetons non révocables côté serveur.
