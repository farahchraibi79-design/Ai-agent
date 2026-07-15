'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { hashPassword } = require('./auth');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DATA_FILE = path.join(DATA_DIR, 'data.json');

let db = null;
let saveTimer = null;

function id() {
  return crypto.randomBytes(8).toString('hex');
}

function now() {
  return Date.now();
}

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

// Comptes de démonstration — mot de passe commun : demo1234
function seed() {
  const pw = hashPassword('demo1234');

  const mkUser = (username, displayName, bio, avatarEmoji, avatarColor, verified = false) => ({
    id: id(),
    username,
    displayName,
    bio,
    avatarEmoji,
    avatarColor,
    verified,
    passwordSalt: pw.salt,
    passwordHash: pw.hash,
    following: [],
    createdAt: now() - Math.floor(Math.random() * 300) * DAY,
  });

  const users = [
    mkUser('lea.danse', 'Léa ✨', 'Danseuse pro 💃 | Paris | Nouveaux tutos chaque semaine', '💃', '#f72585', true),
    mkUser('chef.karim', 'Chef Karim', 'Recettes express en 60 secondes 🍳 Rien que du bon.', '🍳', '#ff9e00', true),
    mkUser('maxgaming', 'MaxGaming', 'Clips gaming & fails 🎮 | 3M de vues et ça monte', '🎮', '#4361ee', false),
    mkUser('yoga.avec.emma', 'Emma Yoga', 'Respire. Étire. Recommence. 🧘‍♀️ Séances tous niveaux', '🧘‍♀️', '#06d6a0', true),
    mkUser('turbo.thomas', 'Thomas Turbo', "Voitures, motos et gros sons 🏎️ L'asphalte c'est la vie", '🏎️', '#e63946', false),
    mkUser('lisa.voyage', 'Lisa Voyage', '✈️ 43 pays et ce n’est pas fini | Conseils & bons plans', '✈️', '#9b5de5', true),
    mkUser('drole.de.dave', 'Dave', 'Je fais des sketchs. Parfois c’est drôle. 😂', '😂', '#118ab2', false),
    mkUser('nina.beats', 'Nina Beats', 'Productrice 🎧 | Mes sons sont libres de droits, servez-vous', '🎧', '#7209b7', true),
  ];

  const byName = Object.fromEntries(users.map((u) => [u.username, u]));

  // Graphe de follows initial
  byName['lea.danse'].following = [byName['nina.beats'].id, byName['chef.karim'].id];
  byName['chef.karim'].following = [byName['lea.danse'].id, byName['lisa.voyage'].id];
  byName['maxgaming'].following = [byName['drole.de.dave'].id, byName['lea.danse'].id];
  byName['yoga.avec.emma'].following = [byName['lisa.voyage'].id];
  byName['turbo.thomas'].following = [byName['maxgaming'].id];
  byName['lisa.voyage'].following = [byName['yoga.avec.emma'].id, byName['chef.karim'].id];
  byName['drole.de.dave'].following = [byName['maxgaming'].id, byName['nina.beats'].id];
  byName['nina.beats'].following = [byName['lea.danse'].id];

  const mkComment = (user, text, age) => ({
    id: id(),
    userId: user.id,
    text,
    likes: [],
    createdAt: now() - age,
  });

  const mkPost = (user, opts) => ({
    id: id(),
    userId: user.id,
    type: 'visual',
    videoUrl: null,
    gradient: opts.gradient,
    emoji: opts.emoji,
    animation: opts.animation || 'float',
    caption: opts.caption,
    hashtags: opts.hashtags,
    music: opts.music,
    likes: opts.likes || [],
    comments: opts.comments || [],
    shares: opts.shares || 0,
    views: opts.views || 0,
    createdAt: now() - opts.age,
  });

  const U = byName;
  const posts = [
    mkPost(U['lea.danse'], {
      gradient: ['#f72585', '#7209b7'],
      emoji: '💃🔥',
      animation: 'pulse',
      caption: 'Nouvelle choré sur le son de @nina.beats — qui relève le défi ? 👀',
      hashtags: ['danse', 'choregraphie', 'defi'],
      music: 'Nina Beats — Nuit Électrique',
      likes: [U['maxgaming'].id, U['chef.karim'].id, U['nina.beats'].id, U['drole.de.dave'].id],
      comments: [
        mkComment(U['nina.beats'], 'Trop fière que tu utilises mon son 🥹🔥', 5 * HOUR),
        mkComment(U['maxgaming'], 'Défi accepté. Résultat demain (préparez-vous à rire)', 3 * HOUR),
        mkComment(U['lisa.voyage'], 'Les pas à 0:12 😍', 1 * HOUR),
      ],
      shares: 128,
      views: 45200,
      age: 8 * HOUR,
    }),
    mkPost(U['chef.karim'], {
      gradient: ['#ff9e00', '#ff5400'],
      emoji: '🍝✨',
      animation: 'float',
      caption: 'Pâtes crémeuses au citron en 60 secondes chrono ⏱️ Recette en com !',
      hashtags: ['cuisine', 'recette', 'pates'],
      music: 'Chef Karim — Son original',
      likes: [U['lea.danse'].id, U['lisa.voyage'].id, U['yoga.avec.emma'].id],
      comments: [
        mkComment(U['chef.karim'], 'Recette : 200g de spaghetti, 1 citron, 20cl de crème, parmesan, poivre. Enjoy 👨‍🍳', 20 * HOUR),
        mkComment(U['lisa.voyage'], 'Testé hier soir, approuvé à 200% 🍋', 12 * HOUR),
      ],
      shares: 342,
      views: 89100,
      age: 22 * HOUR,
    }),
    mkPost(U['maxgaming'], {
      gradient: ['#4361ee', '#3a0ca3'],
      emoji: '🎮💀',
      animation: 'shake',
      caption: 'Le fail du siècle à 2 secondes de la victoire… Ne regardez pas si vous avez un cœur fragile 😭',
      hashtags: ['gaming', 'fail', 'rage'],
      music: 'Son original — MaxGaming',
      likes: [U['drole.de.dave'].id, U['turbo.thomas'].id],
      comments: [
        mkComment(U['drole.de.dave'], 'JE SUIS PLIÉ 😂😂😂', 30 * HOUR),
        mkComment(U['turbo.thomas'], 'La manette a survécu ?', 26 * HOUR),
      ],
      shares: 89,
      views: 32400,
      age: 34 * HOUR,
    }),
    mkPost(U['yoga.avec.emma'], {
      gradient: ['#06d6a0', '#118ab2'],
      emoji: '🧘‍♀️🌅',
      animation: 'breathe',
      caption: 'Routine de 5 minutes pour bien commencer la journée. Sauvegarde pour demain matin ☀️',
      hashtags: ['yoga', 'bienetre', 'matin'],
      music: 'Sons de la nature — Aube',
      likes: [U['lisa.voyage'].id, U['lea.danse'].id, U['nina.beats'].id],
      comments: [mkComment(U['lisa.voyage'], 'Je la fais dans chaque aéroport maintenant 😅🙏', 40 * HOUR)],
      shares: 215,
      views: 51700,
      age: 2 * DAY,
    }),
    mkPost(U['turbo.thomas'], {
      gradient: ['#e63946', '#1d1d1d'],
      emoji: '🏎️💨',
      animation: 'slide',
      caption: 'Le son de ce moteur V8 à froid… montez le volume 🔊',
      hashtags: ['auto', 'v8', 'petrolhead'],
      music: 'Son original — moteur V8',
      likes: [U['maxgaming'].id],
      comments: [mkComment(U['maxgaming'], 'Les frissons 🔊🔊', 50 * HOUR)],
      shares: 56,
      views: 18900,
      age: 3 * DAY,
    }),
    mkPost(U['lisa.voyage'], {
      gradient: ['#9b5de5', '#00bbf9'],
      emoji: '🏝️✈️',
      animation: 'float',
      caption: 'Ce lagon aux Philippines ne semble pas réel. Coût total du voyage en épinglé 📌',
      hashtags: ['voyage', 'philippines', 'paradis'],
      music: 'Nina Beats — Horizon',
      likes: [U['yoga.avec.emma'].id, U['chef.karim'].id, U['lea.danse'].id, U['nina.beats'].id],
      comments: [
        mkComment(U['yoga.avec.emma'], 'Ajouté à ma liste 🥹', 4 * DAY),
        mkComment(U['chef.karim'], 'Et la cuisine locale ?? On veut un épisode spécial !', 3 * DAY),
      ],
      shares: 428,
      views: 103000,
      age: 4 * DAY,
    }),
    mkPost(U['drole.de.dave'], {
      gradient: ['#118ab2', '#073b4c'],
      emoji: '😂🎭',
      animation: 'shake',
      caption: 'POV : ta mère te demande de « juste regarder » son téléphone 📱',
      hashtags: ['humour', 'sketch', 'pov'],
      music: 'Son original — Dave',
      likes: [U['maxgaming'].id, U['lea.danse'].id, U['turbo.thomas'].id],
      comments: [mkComment(U['lea.danse'], 'C’est TELLEMENT ça 😭😂', 5 * DAY)],
      shares: 194,
      views: 67300,
      age: 5 * DAY,
    }),
    mkPost(U['nina.beats'], {
      gradient: ['#7209b7', '#f72585'],
      emoji: '🎧🎹',
      animation: 'pulse',
      caption: 'Nouveau son « Nuit Électrique » dispo — libre de droits pour vos vidéos 🎁',
      hashtags: ['musique', 'beatmaker', 'libre'],
      music: 'Nina Beats — Nuit Électrique',
      likes: [U['lea.danse'].id, U['drole.de.dave'].id],
      comments: [mkComment(U['lea.danse'], 'Je fonce faire une choré dessus 🏃‍♀️', 6 * DAY)],
      shares: 267,
      views: 41800,
      age: 6 * DAY,
    }),
    mkPost(U['chef.karim'], {
      gradient: ['#ffba08', '#e85d04'],
      emoji: '🥐☕',
      animation: 'float',
      caption: 'Croissants maison : la technique du pliage expliquée simplement 🇫🇷',
      hashtags: ['patisserie', 'croissant', 'faitmaison'],
      music: 'Jazz de café — Playlist',
      likes: [U['lisa.voyage'].id, U['yoga.avec.emma'].id],
      comments: [],
      shares: 156,
      views: 38600,
      age: 7 * DAY,
    }),
    mkPost(U['lea.danse'], {
      gradient: ['#ff006e', '#8338ec'],
      emoji: '🩰✨',
      animation: 'breathe',
      caption: 'Du classique au street : 10 ans de danse en 15 secondes 🥹',
      hashtags: ['danse', 'evolution', 'passion'],
      music: 'Orchestre → Nina Beats (mashup)',
      likes: [U['nina.beats'].id, U['chef.karim'].id, U['drole.de.dave'].id, U['maxgaming'].id, U['lisa.voyage'].id],
      comments: [mkComment(U['nina.beats'], 'La transition à 0:07 est PARFAITE', 8 * DAY)],
      shares: 512,
      views: 156000,
      age: 9 * DAY,
    }),
    mkPost(U['maxgaming'], {
      gradient: ['#3a86ff', '#001d3d'],
      emoji: '🏆🎮',
      animation: 'pulse',
      caption: 'On l’a fait. Champions du tournoi régional 🏆 Merci pour vos encouragements !',
      hashtags: ['gaming', 'esport', 'victoire'],
      music: 'Hymne de la victoire',
      likes: [U['drole.de.dave'].id, U['turbo.thomas'].id, U['lea.danse'].id],
      comments: [mkComment(U['turbo.thomas'], 'GG mon pote 🏆', 10 * DAY)],
      shares: 78,
      views: 24500,
      age: 11 * DAY,
    }),
    mkPost(U['yoga.avec.emma'], {
      gradient: ['#80ed99', '#22577a'],
      emoji: '🌿🕊️',
      animation: 'breathe',
      caption: 'Rappel du jour : tu as le droit de ralentir. Respire profondément 3 fois, là, maintenant 🌿',
      hashtags: ['bienetre', 'meditation', 'calme'],
      music: 'Pluie douce — Ambiance',
      likes: [U['lisa.voyage'].id, U['nina.beats'].id],
      comments: [],
      shares: 301,
      views: 47200,
      age: 13 * DAY,
    }),
  ];

  return { users, posts };
}

function load() {
  if (db) return db;
  try {
    db = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  } catch {
    db = seed();
    persist();
  }
  return db;
}

function persist() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2));
}

// Sauvegarde différée pour regrouper les écritures rapprochées.
function save() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    persist();
  }, 250);
}

module.exports = { load, save, id, now };
