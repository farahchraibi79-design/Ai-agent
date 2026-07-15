'use strict';

const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const { hashPassword, verifyPassword, signToken, optionalAuth, requireAuth } = require('./auth');
const store = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;
const UPLOAD_DIR = path.join(__dirname, '..', 'uploads');
const MAX_VIDEO_BYTES = 60 * 1024 * 1024; // 60 Mo

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

app.use(express.json({ limit: '1mb' }));
app.use(optionalAuth);
app.use(express.static(path.join(__dirname, '..', 'public')));
app.use('/uploads', express.static(UPLOAD_DIR));

const db = store.load();

// ---------- Helpers ----------

function findUser(userId) {
  return db.users.find((u) => u.id === userId) || null;
}

function publicUser(user, viewerId) {
  if (!user) return null;
  const followers = db.users.filter((u) => u.following.includes(user.id)).length;
  const totalLikes = db.posts
    .filter((p) => p.userId === user.id)
    .reduce((sum, p) => sum + p.likes.length, 0);
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    bio: user.bio,
    avatarEmoji: user.avatarEmoji,
    avatarColor: user.avatarColor,
    verified: user.verified,
    followers,
    following: user.following.length,
    totalLikes,
    isFollowing: viewerId ? (findUser(viewerId)?.following || []).includes(user.id) : false,
    isMe: viewerId === user.id,
  };
}

function publicComment(comment, viewerId) {
  return {
    id: comment.id,
    text: comment.text,
    likes: comment.likes.length,
    likedByMe: viewerId ? comment.likes.includes(viewerId) : false,
    createdAt: comment.createdAt,
    user: publicUser(findUser(comment.userId), viewerId),
  };
}

function publicPost(post, viewerId) {
  return {
    id: post.id,
    type: post.type,
    videoUrl: post.videoUrl,
    gradient: post.gradient,
    emoji: post.emoji,
    animation: post.animation,
    caption: post.caption,
    hashtags: post.hashtags,
    music: post.music,
    likes: post.likes.length,
    likedByMe: viewerId ? post.likes.includes(viewerId) : false,
    commentCount: post.comments.length,
    shares: post.shares,
    views: post.views,
    createdAt: post.createdAt,
    user: publicUser(findUser(post.userId), viewerId),
  };
}

// Score « Pour toi » : engagement pondéré, dégradé avec l'ancienneté.
function forYouScore(post) {
  const ageHours = (store.now() - post.createdAt) / 3_600_000;
  const engagement = post.likes.length * 3 + post.comments.length * 4 + post.shares * 2 + post.views * 0.01;
  return engagement / Math.pow(ageHours + 2, 1.2);
}

function extractHashtags(caption, explicit) {
  const fromCaption = [...String(caption || '').matchAll(/#([\p{L}\p{N}_]+)/gu)].map((m) => m[1].toLowerCase());
  const fromList = Array.isArray(explicit)
    ? explicit.map((h) => String(h).replace(/^#/, '').toLowerCase()).filter(Boolean)
    : [];
  return [...new Set([...fromList, ...fromCaption])].slice(0, 10);
}

// ---------- Authentification ----------

app.post('/api/auth/register', (req, res) => {
  const { username, displayName, password } = req.body || {};
  const name = String(username || '').trim().toLowerCase();
  if (!/^[a-z0-9._]{3,24}$/.test(name)) {
    return res.status(400).json({ error: 'Nom d’utilisateur invalide (3 à 24 caractères : lettres, chiffres, . ou _)' });
  }
  if (!password || String(password).length < 8) {
    return res.status(400).json({ error: 'Le mot de passe doit contenir au moins 8 caractères' });
  }
  if (db.users.some((u) => u.username === name)) {
    return res.status(409).json({ error: 'Ce nom d’utilisateur est déjà pris' });
  }
  const { salt, hash } = hashPassword(String(password));
  const colors = ['#f72585', '#4361ee', '#06d6a0', '#ff9e00', '#9b5de5', '#e63946', '#118ab2', '#7209b7'];
  const emojis = ['😀', '🚀', '🌟', '🎨', '🎵', '🌈', '🦊', '🐼'];
  const user = {
    id: store.id(),
    username: name,
    displayName: String(displayName || name).trim().slice(0, 40) || name,
    bio: '',
    avatarEmoji: emojis[crypto.randomInt(emojis.length)],
    avatarColor: colors[crypto.randomInt(colors.length)],
    verified: false,
    passwordSalt: salt,
    passwordHash: hash,
    following: [],
    createdAt: store.now(),
  };
  db.users.push(user);
  store.save();
  res.json({ token: signToken(user.id), user: publicUser(user, user.id) });
});

app.post('/api/auth/login', (req, res) => {
  const { username, password } = req.body || {};
  const user = db.users.find((u) => u.username === String(username || '').trim().toLowerCase());
  if (!user || !verifyPassword(String(password || ''), user.passwordSalt, user.passwordHash)) {
    return res.status(401).json({ error: 'Identifiants incorrects' });
  }
  res.json({ token: signToken(user.id), user: publicUser(user, user.id) });
});

app.get('/api/me', requireAuth, (req, res) => {
  res.json({ user: publicUser(findUser(req.userId), req.userId) });
});

app.patch('/api/me', requireAuth, (req, res) => {
  const user = findUser(req.userId);
  const { displayName, bio, avatarEmoji } = req.body || {};
  if (displayName !== undefined) user.displayName = String(displayName).trim().slice(0, 40) || user.displayName;
  if (bio !== undefined) user.bio = String(bio).trim().slice(0, 160);
  if (avatarEmoji !== undefined) user.avatarEmoji = String(avatarEmoji).slice(0, 8) || user.avatarEmoji;
  store.save();
  res.json({ user: publicUser(user, req.userId) });
});

// ---------- Flux ----------

app.get('/api/feed', (req, res) => {
  const tab = req.query.tab === 'following' ? 'following' : 'foryou';
  let posts = [...db.posts];
  if (tab === 'following') {
    if (!req.userId) return res.status(401).json({ error: 'Connecte-toi pour voir tes abonnements' });
    const following = findUser(req.userId)?.following || [];
    posts = posts.filter((p) => following.includes(p.userId));
    posts.sort((a, b) => b.createdAt - a.createdAt);
  } else {
    posts.sort((a, b) => forYouScore(b) - forYouScore(a));
  }
  res.json({ posts: posts.map((p) => publicPost(p, req.userId)) });
});

// ---------- Publications ----------

app.post('/api/upload', requireAuth, (req, res) => {
  const type = String(req.headers['content-type'] || '');
  if (!type.startsWith('video/')) {
    return res.status(400).json({ error: 'Envoie un fichier vidéo (mp4, webm…)' });
  }
  const ext = type.includes('webm') ? 'webm' : type.includes('quicktime') ? 'mov' : 'mp4';
  const videoId = `${store.id()}.${ext}`;
  const filePath = path.join(UPLOAD_DIR, videoId);
  const out = fs.createWriteStream(filePath);
  let size = 0;
  let aborted = false;

  req.on('data', (chunk) => {
    size += chunk.length;
    if (size > MAX_VIDEO_BYTES && !aborted) {
      aborted = true;
      out.destroy();
      fs.unlink(filePath, () => {});
      res.status(413).json({ error: 'Vidéo trop volumineuse (60 Mo max)' });
      req.destroy();
    }
  });
  req.pipe(out);
  out.on('finish', () => {
    if (!aborted) res.json({ videoUrl: `/uploads/${videoId}` });
  });
  out.on('error', () => {
    if (!aborted) res.status(500).json({ error: 'Échec de l’enregistrement de la vidéo' });
  });
});

app.post('/api/posts', requireAuth, (req, res) => {
  const { type, caption, music, gradient, emoji, animation, videoUrl, hashtags } = req.body || {};
  const cap = String(caption || '').trim().slice(0, 300);
  if (!cap) return res.status(400).json({ error: 'La description est obligatoire' });

  const post = {
    id: store.id(),
    userId: req.userId,
    type: type === 'video' ? 'video' : 'visual',
    videoUrl: null,
    gradient: ['#f72585', '#7209b7'],
    emoji: '✨',
    animation: 'float',
    caption: cap,
    hashtags: extractHashtags(cap, hashtags),
    music: String(music || 'Son original').trim().slice(0, 80) || 'Son original',
    likes: [],
    comments: [],
    shares: 0,
    views: 0,
    createdAt: store.now(),
  };

  if (post.type === 'video') {
    const url = String(videoUrl || '');
    if (!/^\/uploads\/[a-f0-9]{16}\.(mp4|webm|mov)$/.test(url) || !fs.existsSync(path.join(UPLOAD_DIR, path.basename(url)))) {
      return res.status(400).json({ error: 'Vidéo introuvable — recommence l’envoi' });
    }
    post.videoUrl = url;
  } else {
    if (Array.isArray(gradient) && gradient.length === 2 && gradient.every((c) => /^#[0-9a-fA-F]{6}$/.test(c))) {
      post.gradient = gradient;
    }
    post.emoji = String(emoji || '✨').slice(0, 12) || '✨';
    if (['float', 'pulse', 'shake', 'breathe', 'slide'].includes(animation)) post.animation = animation;
  }

  db.posts.push(post);
  store.save();
  res.json({ post: publicPost(post, req.userId) });
});

app.delete('/api/posts/:id', requireAuth, (req, res) => {
  const idx = db.posts.findIndex((p) => p.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Publication introuvable' });
  if (db.posts[idx].userId !== req.userId) return res.status(403).json({ error: 'Tu ne peux supprimer que tes publications' });
  const [removed] = db.posts.splice(idx, 1);
  if (removed.videoUrl) fs.unlink(path.join(UPLOAD_DIR, path.basename(removed.videoUrl)), () => {});
  store.save();
  res.json({ ok: true });
});

app.post('/api/posts/:id/like', requireAuth, (req, res) => {
  const post = db.posts.find((p) => p.id === req.params.id);
  if (!post) return res.status(404).json({ error: 'Publication introuvable' });
  const i = post.likes.indexOf(req.userId);
  if (i === -1) post.likes.push(req.userId);
  else post.likes.splice(i, 1);
  store.save();
  res.json({ likes: post.likes.length, likedByMe: i === -1 });
});

app.post('/api/posts/:id/view', (req, res) => {
  const post = db.posts.find((p) => p.id === req.params.id);
  if (!post) return res.status(404).json({ error: 'Publication introuvable' });
  post.views += 1;
  store.save();
  res.json({ views: post.views });
});

app.post('/api/posts/:id/share', (req, res) => {
  const post = db.posts.find((p) => p.id === req.params.id);
  if (!post) return res.status(404).json({ error: 'Publication introuvable' });
  post.shares += 1;
  store.save();
  res.json({ shares: post.shares });
});

// ---------- Commentaires ----------

app.get('/api/posts/:id/comments', (req, res) => {
  const post = db.posts.find((p) => p.id === req.params.id);
  if (!post) return res.status(404).json({ error: 'Publication introuvable' });
  const comments = [...post.comments]
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((c) => publicComment(c, req.userId));
  res.json({ comments });
});

app.post('/api/posts/:id/comments', requireAuth, (req, res) => {
  const post = db.posts.find((p) => p.id === req.params.id);
  if (!post) return res.status(404).json({ error: 'Publication introuvable' });
  const text = String((req.body || {}).text || '').trim().slice(0, 300);
  if (!text) return res.status(400).json({ error: 'Le commentaire est vide' });
  const comment = { id: store.id(), userId: req.userId, text, likes: [], createdAt: store.now() };
  post.comments.push(comment);
  store.save();
  res.json({ comment: publicComment(comment, req.userId), commentCount: post.comments.length });
});

app.post('/api/posts/:postId/comments/:commentId/like', requireAuth, (req, res) => {
  const post = db.posts.find((p) => p.id === req.params.postId);
  const comment = post?.comments.find((c) => c.id === req.params.commentId);
  if (!comment) return res.status(404).json({ error: 'Commentaire introuvable' });
  const i = comment.likes.indexOf(req.userId);
  if (i === -1) comment.likes.push(req.userId);
  else comment.likes.splice(i, 1);
  store.save();
  res.json({ likes: comment.likes.length, likedByMe: i === -1 });
});

// ---------- Utilisateurs ----------

app.get('/api/users/:id', (req, res) => {
  const user = findUser(req.params.id) || db.users.find((u) => u.username === req.params.id);
  if (!user) return res.status(404).json({ error: 'Utilisateur introuvable' });
  const posts = db.posts
    .filter((p) => p.userId === user.id)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((p) => publicPost(p, req.userId));
  res.json({ user: publicUser(user, req.userId), posts });
});

app.post('/api/users/:id/follow', requireAuth, (req, res) => {
  const target = findUser(req.params.id);
  if (!target) return res.status(404).json({ error: 'Utilisateur introuvable' });
  if (target.id === req.userId) return res.status(400).json({ error: 'Tu ne peux pas t’abonner à toi-même' });
  const me = findUser(req.userId);
  const i = me.following.indexOf(target.id);
  if (i === -1) me.following.push(target.id);
  else me.following.splice(i, 1);
  store.save();
  res.json({ isFollowing: i === -1, followers: db.users.filter((u) => u.following.includes(target.id)).length });
});

// ---------- Découverte ----------

app.get('/api/search', (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase().replace(/^#/, '');
  if (!q) return res.json({ users: [], posts: [] });
  const users = db.users
    .filter((u) => u.username.includes(q) || u.displayName.toLowerCase().includes(q))
    .slice(0, 12)
    .map((u) => publicUser(u, req.userId));
  const posts = db.posts
    .filter((p) => p.caption.toLowerCase().includes(q) || p.hashtags.some((h) => h.includes(q)))
    .sort((a, b) => forYouScore(b) - forYouScore(a))
    .slice(0, 24)
    .map((p) => publicPost(p, req.userId));
  res.json({ users, posts });
});

app.get('/api/trending', (req, res) => {
  const counts = new Map();
  for (const post of db.posts) {
    const weight = 1 + post.likes.length + post.comments.length;
    for (const tag of post.hashtags) counts.set(tag, (counts.get(tag) || 0) + weight);
  }
  const hashtags = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([tag, score]) => ({ tag, score }));
  const creators = [...db.users]
    .map((u) => publicUser(u, req.userId))
    .sort((a, b) => b.followers - a.followers)
    .slice(0, 6);
  res.json({ hashtags, creators });
});

// ---------- Activité ----------

app.get('/api/activity', requireAuth, (req, res) => {
  const myPosts = db.posts.filter((p) => p.userId === req.userId);
  const events = [];
  for (const post of myPosts) {
    for (const uid of post.likes) {
      if (uid !== req.userId) events.push({ type: 'like', user: publicUser(findUser(uid), req.userId), post: { id: post.id, emoji: post.emoji, caption: post.caption }, createdAt: post.createdAt });
    }
    for (const c of post.comments) {
      if (c.userId !== req.userId) events.push({ type: 'comment', user: publicUser(findUser(c.userId), req.userId), post: { id: post.id, emoji: post.emoji, caption: post.caption }, text: c.text, createdAt: c.createdAt });
    }
  }
  for (const u of db.users) {
    if (u.id !== req.userId && u.following.includes(req.userId)) {
      events.push({ type: 'follow', user: publicUser(u, req.userId), createdAt: u.createdAt });
    }
  }
  events.sort((a, b) => b.createdAt - a.createdAt);
  res.json({ events: events.slice(0, 50) });
});

// ---------- SPA fallback ----------

app.get(/^\/(?!api\/|uploads\/).*/, (_req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`✨ VibeClip est lancé sur http://localhost:${PORT}`);
  console.log('   Comptes de démo : lea.danse, chef.karim, maxgaming… (mot de passe : demo1234)');
});
