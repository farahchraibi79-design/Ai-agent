'use strict';

/* ===== VibeClip — application monopage ===== */

// ---------- État ----------
const state = {
  token: localStorage.getItem('vibeclip_token') || null,
  me: null,
  feedTab: 'foryou',
  currentView: 'feed',
  profileUserId: null, // profil actuellement affiché
  viewedPosts: new Set(), // vues déjà comptées cette session
  uploadedVideoUrl: null,
  createType: 'visual',
  gradient: ['#f72585', '#7209b7'],
  animation: 'float',
};

const GRADIENTS = [
  ['#f72585', '#7209b7'], ['#ff9e00', '#ff5400'], ['#4361ee', '#3a0ca3'],
  ['#06d6a0', '#118ab2'], ['#9b5de5', '#00bbf9'], ['#e63946', '#1d1d1d'],
  ['#80ed99', '#22577a'], ['#ffba08', '#e85d04'], ['#ff006e', '#8338ec'],
];

const ANIMATIONS = [
  { id: 'float', label: 'Flottant' }, { id: 'pulse', label: 'Pulsation' },
  { id: 'shake', label: 'Secousse' }, { id: 'breathe', label: 'Respiration' },
  { id: 'slide', label: 'Glissement' },
];

// ---------- API ----------
async function api(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body && !(options.body instanceof Blob) && typeof options.body !== 'string') {
    options.body = JSON.stringify(options.body);
    headers['Content-Type'] = 'application/json';
  }
  if (state.token) headers['Authorization'] = `Bearer ${state.token}`;
  const res = await fetch(`/api${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Erreur ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

// ---------- Utilitaires ----------
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k === 'style') node.style.cssText = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else node.setAttribute(k, v);
  }
  for (const child of children.flat()) {
    if (child == null) continue;
    node.append(child.nodeType ? child : document.createTextNode(child));
  }
  return node;
}

function fmtCount(n) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace('.0', '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace('.0', '')}k`;
  return String(n);
}

function fmtTime(ts) {
  const diff = Date.now() - ts;
  const min = Math.floor(diff / 60_000);
  if (min < 1) return 'à l’instant';
  if (min < 60) return `il y a ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `il y a ${h} h`;
  const d = Math.floor(h / 24);
  if (d < 30) return `il y a ${d} j`;
  return new Date(ts).toLocaleDateString('fr-FR');
}

let toastTimer = null;
function toast(msg) {
  const node = $('#toast');
  node.textContent = msg;
  node.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.add('hidden'), 2500);
}

function avatarNode(user, size = '') {
  return el('div', {
    class: `avatar ${size}`.trim(),
    style: `background:${user.avatarColor}`,
    onclick: (e) => { e.stopPropagation(); openProfile(user.id); },
  }, user.avatarEmoji);
}

function captionNodes(post) {
  // Rend les #hashtags cliquables dans la description
  const parts = post.caption.split(/(#[\p{L}\p{N}_]+)/gu);
  return parts.map((part) =>
    part.startsWith('#')
      ? el('span', {
          class: 'hashtag',
          onclick: (e) => { e.stopPropagation(); searchFor(part); },
        }, part)
      : part
  );
}

function requireLogin() {
  if (state.me) return true;
  openAuthModal();
  return false;
}

// ---------- Navigation ----------
function showView(name) {
  if (name === 'create' || name === 'activity') {
    if (!state.me) { openAuthModal(); return; }
  }
  if (name === 'profile' && !state.profileUserId && !state.me) { openAuthModal(); return; }

  state.currentView = name;
  $$('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${name}`));
  $$('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.view === name));

  pauseAllVideos();
  if (name === 'feed') refreshFeedPlayback();
  if (name === 'discover') loadTrending();
  if (name === 'activity') loadActivity();
  if (name === 'profile') loadProfile(state.profileUserId || state.me?.id);
}

$$('.nav-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (btn.dataset.view === 'profile') state.profileUserId = null; // le bouton nav ouvre MON profil
    showView(btn.dataset.view);
  });
});

// ---------- Cartes de publication ----------
function renderPostCard(post, { inViewer = false } = {}) {
  const media = el('div', { class: 'post-media' });
  if (post.type === 'video' && post.videoUrl) {
    const video = el('video', { src: post.videoUrl, loop: '', playsinline: '', preload: 'metadata' });
    video.muted = true;
    video.addEventListener('click', () => (video.paused ? video.play() : video.pause()));
    media.append(video);
  } else {
    media.classList.add('visual-bg', `anim-${post.animation}`);
    media.style.background = `linear-gradient(135deg, ${post.gradient[0]}, ${post.gradient[1]})`;
    media.style.backgroundSize = '200% 200%';
    media.append(el('span', { class: 'visual-emoji' }, post.emoji));
  }

  const likeBtn = el('button', { class: `action-btn ${post.likedByMe ? 'liked' : ''}` },
    el('span', { class: 'icon' }, post.likedByMe ? '❤️' : '🤍'),
    el('span', { class: 'count' }, fmtCount(post.likes)),
  );
  likeBtn.addEventListener('click', () => toggleLike(post, likeBtn));

  const commentBtn = el('button', { class: 'action-btn' },
    el('span', { class: 'icon' }, '💬'),
    el('span', { class: 'count' }, fmtCount(post.commentCount)),
  );
  commentBtn.addEventListener('click', () => openComments(post, commentBtn));

  const shareBtn = el('button', { class: 'action-btn' },
    el('span', { class: 'icon' }, '↗️'),
    el('span', { class: 'count' }, fmtCount(post.shares)),
  );
  shareBtn.addEventListener('click', () => sharePost(post, shareBtn));

  const followBadge = post.user.isMe ? null : el('button', {
    class: `follow-badge ${post.user.isFollowing ? 'following' : ''}`,
    onclick: (e) => { e.stopPropagation(); toggleFollow(post.user, e.currentTarget); },
  }, post.user.isFollowing ? '✓' : '+');

  const actions = el('div', { class: 'post-actions' },
    el('div', { class: 'action-avatar' }, avatarNode(post.user), followBadge),
    likeBtn, commentBtn, shareBtn,
    el('div', { class: 'action-btn' },
      el('span', { class: 'icon' }, '👁️'),
      el('span', { class: 'count' }, fmtCount(post.views)),
    ),
  );

  const info = el('div', { class: 'post-info' },
    el('div', { class: 'post-username', onclick: () => openProfile(post.user.id) },
      `@${post.user.username} `,
      post.user.verified ? el('span', { class: 'verified' }, '✔') : null,
    ),
    el('div', { class: 'post-caption' }, captionNodes(post)),
    el('div', { class: 'post-music' }, '🎵 ',
      el('span', { class: 'music-label' }, `${post.music}  •  ${post.music}`),
    ),
  );

  const card = el('div', { class: 'post-card', dataset: { postId: post.id } }, media, info, actions);

  // Double-tap = like avec cœur animé
  let lastTap = 0;
  card.addEventListener('pointerdown', (e) => {
    const now = Date.now();
    if (now - lastTap < 320) {
      if (state.me && !post.likedByMe) toggleLike(post, likeBtn);
      const heart = el('span', { class: 'heart-burst' }, '❤️');
      heart.style.left = `${e.offsetX - 45}px`;
      heart.style.top = `${e.offsetY - 45}px`;
      card.append(heart);
      setTimeout(() => heart.remove(), 700);
    }
    lastTap = now;
  });

  if (!inViewer) card._post = post;
  return card;
}

// ---------- Flux ----------
let feedObserver = null;

async function loadFeed() {
  const scroller = $('#feed-scroller');
  const empty = $('#feed-empty');
  scroller.innerHTML = '';
  empty.classList.add('hidden');

  let posts = [];
  try {
    ({ posts } = await api(`/feed?tab=${state.feedTab}`));
  } catch (err) {
    if (err.status === 401) {
      empty.classList.remove('hidden');
      $('#feed-empty-text').textContent = 'Connecte-toi pour voir les créateurs que tu suis';
      return;
    }
    toast(err.message);
    return;
  }

  if (!posts.length) {
    empty.classList.remove('hidden');
    $('#feed-empty-text').textContent = state.feedTab === 'following'
      ? 'Abonne-toi à des créateurs pour remplir ce flux ✨'
      : 'Aucune vidéo pour le moment — sois la première personne à publier !';
    return;
  }

  for (const post of posts) scroller.append(renderPostCard(post));
  setupFeedObserver();
}

function setupFeedObserver() {
  feedObserver?.disconnect();
  feedObserver = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const card = entry.target;
      const video = card.querySelector('video');
      if (entry.isIntersecting && entry.intersectionRatio > 0.6) {
        video?.play().catch(() => {});
        countView(card._post);
      } else {
        video?.pause();
      }
    }
  }, { root: $('#feed-scroller'), threshold: [0.6] });
  $$('#feed-scroller .post-card').forEach((c) => feedObserver.observe(c));
}

function pauseAllVideos() {
  $$('video').forEach((v) => v.pause());
}

function refreshFeedPlayback() {
  // Relance la lecture de la carte visible
  setupFeedObserver();
}

function countView(post) {
  if (!post || state.viewedPosts.has(post.id)) return;
  state.viewedPosts.add(post.id);
  api(`/posts/${post.id}/view`, { method: 'POST' }).catch(() => {});
}

$$('.feed-tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    if (tab.dataset.tab === 'following' && !requireLogin()) return;
    state.feedTab = tab.dataset.tab;
    $$('.feed-tab').forEach((t) => t.classList.toggle('active', t === tab));
    loadFeed();
  });
});

// ---------- Actions sur les publications ----------
async function toggleLike(post, btn) {
  if (!requireLogin()) return;
  try {
    const { likes, likedByMe } = await api(`/posts/${post.id}/like`, { method: 'POST' });
    post.likes = likes;
    post.likedByMe = likedByMe;
    btn.classList.toggle('liked', likedByMe);
    btn.querySelector('.icon').textContent = likedByMe ? '❤️' : '🤍';
    btn.querySelector('.count').textContent = fmtCount(likes);
  } catch (err) {
    toast(err.message);
  }
}

async function sharePost(post, btn) {
  try {
    const url = `${location.origin}/?post=${post.id}`;
    if (navigator.share) {
      await navigator.share({ title: `@${post.user.username} sur VibeClip`, url });
    } else {
      await navigator.clipboard.writeText(url);
      toast('Lien copié dans le presse-papiers 🔗');
    }
    const { shares } = await api(`/posts/${post.id}/share`, { method: 'POST' });
    post.shares = shares;
    btn.querySelector('.count').textContent = fmtCount(shares);
  } catch {
    /* partage annulé */
  }
}

async function toggleFollow(user, badgeOrBtn) {
  if (!requireLogin()) return;
  try {
    const { isFollowing } = await api(`/users/${user.id}/follow`, { method: 'POST' });
    user.isFollowing = isFollowing;
    // Met à jour tous les badges/boutons de ce créateur à l'écran
    $$('.follow-badge, .btn-follow').forEach(() => {});
    if (badgeOrBtn.classList.contains('follow-badge')) {
      badgeOrBtn.classList.toggle('following', isFollowing);
      badgeOrBtn.textContent = isFollowing ? '✓' : '+';
    } else {
      badgeOrBtn.classList.toggle('following', isFollowing);
      badgeOrBtn.textContent = isFollowing ? 'Abonné ✓' : 'S’abonner';
    }
    toast(isFollowing ? `Tu suis @${user.username} 🎉` : `Tu ne suis plus @${user.username}`);
  } catch (err) {
    toast(err.message);
  }
}

// ---------- Commentaires ----------
let activeCommentPost = null;
let activeCommentBtn = null;

async function openComments(post, btn) {
  activeCommentPost = post;
  activeCommentBtn = btn || null;
  $('#comments-sheet').classList.remove('hidden');
  $('#comments-title').textContent = `${fmtCount(post.commentCount)} commentaires`;
  const list = $('#comments-list');
  list.innerHTML = '';
  try {
    const { comments } = await api(`/posts/${post.id}/comments`);
    renderComments(comments);
  } catch (err) {
    toast(err.message);
  }
}

function renderComments(comments) {
  const list = $('#comments-list');
  list.innerHTML = '';
  if (!comments.length) {
    list.append(el('div', { class: 'comments-empty' }, 'Aucun commentaire. Lance la conversation ! 💬'));
    return;
  }
  for (const c of comments) {
    const likeBtn = el('button', { class: `comment-like ${c.likedByMe ? 'liked' : ''}` },
      `${c.likedByMe ? '❤️' : '🤍'} ${fmtCount(c.likes)}`);
    likeBtn.addEventListener('click', async () => {
      if (!requireLogin()) return;
      try {
        const { likes, likedByMe } = await api(`/posts/${activeCommentPost.id}/comments/${c.id}/like`, { method: 'POST' });
        likeBtn.textContent = `${likedByMe ? '❤️' : '🤍'} ${fmtCount(likes)}`;
        likeBtn.classList.toggle('liked', likedByMe);
      } catch (err) {
        toast(err.message);
      }
    });
    list.append(el('div', { class: 'comment' },
      avatarNode(c.user, 'small'),
      el('div', { class: 'comment-body' },
        el('div', { class: 'comment-author' }, `@${c.user.username}`),
        el('div', { class: 'comment-text' }, c.text),
        el('div', { class: 'comment-meta' }, fmtTime(c.createdAt), likeBtn),
      ),
    ));
  }
}

$('#comments-close').addEventListener('click', () => $('#comments-sheet').classList.add('hidden'));
$('#comments-sheet .sheet-backdrop').addEventListener('click', () => $('#comments-sheet').classList.add('hidden'));

$('#comment-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!requireLogin() || !activeCommentPost) return;
  const input = $('#comment-input');
  const text = input.value.trim();
  if (!text) return;
  try {
    const { commentCount } = await api(`/posts/${activeCommentPost.id}/comments`, {
      method: 'POST',
      body: { text },
    });
    input.value = '';
    activeCommentPost.commentCount = commentCount;
    $('#comments-title').textContent = `${fmtCount(commentCount)} commentaires`;
    activeCommentBtn?.querySelector('.count') &&
      (activeCommentBtn.querySelector('.count').textContent = fmtCount(commentCount));
    const { comments } = await api(`/posts/${activeCommentPost.id}/comments`);
    renderComments(comments);
  } catch (err) {
    toast(err.message);
  }
});

// ---------- Découvrir ----------
async function loadTrending() {
  try {
    const { hashtags, creators } = await api('/trending');
    const tags = $('#trending-tags');
    tags.innerHTML = '';
    for (const { tag, score } of hashtags) {
      tags.append(el('button', {
        class: 'tag-chip',
        onclick: () => searchFor(`#${tag}`),
      }, `#${tag}`, el('span', { class: 'tag-score' }, fmtCount(score))));
    }
    renderCreatorList($('#trending-creators'), creators);
  } catch (err) {
    toast(err.message);
  }
}

function renderCreatorList(container, users) {
  container.innerHTML = '';
  if (!users.length) {
    container.append(el('p', { class: 'form-hint' }, 'Aucun résultat'));
    return;
  }
  for (const user of users) {
    const followBtn = user.isMe ? null : el('button', {
      class: `btn-follow ${user.isFollowing ? 'following' : ''}`,
      onclick: (e) => { e.stopPropagation(); toggleFollow(user, e.currentTarget); },
    }, user.isFollowing ? 'Abonné ✓' : 'S’abonner');
    container.append(el('div', { class: 'creator-row', onclick: () => openProfile(user.id) },
      avatarNode(user),
      el('div', { class: 'creator-info' },
        el('div', { class: 'creator-name' }, user.displayName, user.verified ? ' ✔' : ''),
        el('div', { class: 'creator-sub' }, `@${user.username} · ${fmtCount(user.followers)} abonnés`),
      ),
      followBtn,
    ));
  }
}

function renderPostGrid(container, posts) {
  container.innerHTML = '';
  if (!posts.length) {
    container.append(el('p', { class: 'form-hint' }, 'Aucune vidéo'));
    return;
  }
  for (const post of posts) {
    const item = el('div', { class: 'grid-item', onclick: () => openViewer(post) });
    if (post.type === 'video' && post.videoUrl) {
      item.append(el('video', { src: post.videoUrl, preload: 'metadata', muted: '' }));
    } else {
      item.style.background = `linear-gradient(135deg, ${post.gradient[0]}, ${post.gradient[1]})`;
      item.append(el('span', { class: 'grid-emoji' }, post.emoji));
    }
    item.append(el('span', { class: 'grid-views' }, `▶ ${fmtCount(post.views)}`));
    container.append(item);
  }
}

let searchTimer = null;
$('#search-input').addEventListener('input', (e) => {
  clearTimeout(searchTimer);
  const q = e.target.value.trim();
  if (!q) {
    $('#discover-home').classList.remove('hidden');
    $('#search-results').classList.add('hidden');
    return;
  }
  searchTimer = setTimeout(() => runSearch(q), 300);
});

async function runSearch(q) {
  try {
    const { users, posts } = await api(`/search?q=${encodeURIComponent(q)}`);
    $('#discover-home').classList.add('hidden');
    $('#search-results').classList.remove('hidden');
    renderCreatorList($('#result-users'), users);
    renderPostGrid($('#result-posts'), posts);
  } catch (err) {
    toast(err.message);
  }
}

function searchFor(query) {
  showView('discover');
  const input = $('#search-input');
  input.value = query;
  runSearch(query.trim());
}

// ---------- Visionneuse ----------
function openViewer(post) {
  const viewer = $('#post-viewer');
  const content = $('#viewer-content');
  content.innerHTML = '';
  content.append(renderPostCard(post, { inViewer: true }));
  viewer.classList.remove('hidden');
  content.querySelector('video')?.play().catch(() => {});
  countView(post);
}

$('#viewer-close').addEventListener('click', () => {
  $('#post-viewer').classList.add('hidden');
  $('#viewer-content').innerHTML = '';
});

// ---------- Créer ----------
function initCreateView() {
  const swatches = $('#gradient-choices');
  for (const g of GRADIENTS) {
    const swatch = el('button', {
      class: `gradient-swatch ${g === state.gradient ? 'active' : ''}`,
      style: `background:linear-gradient(135deg, ${g[0]}, ${g[1]})`,
    });
    swatch.addEventListener('click', () => {
      state.gradient = g;
      $$('.gradient-swatch').forEach((s) => s.classList.toggle('active', s === swatch));
      updatePreview();
    });
    swatches.append(swatch);
  }

  const chips = $('#animation-choices');
  for (const anim of ANIMATIONS) {
    const chip = el('button', { class: `chip ${anim.id === state.animation ? 'active' : ''}` }, anim.label);
    chip.addEventListener('click', () => {
      state.animation = anim.id;
      $$('#animation-choices .chip').forEach((c) => c.classList.toggle('active', c === chip));
      updatePreview();
    });
    chips.append(chip);
  }

  $('#input-emoji').addEventListener('input', updatePreview);

  $('#type-visual').addEventListener('click', () => setCreateType('visual'));
  $('#type-video').addEventListener('click', () => setCreateType('video'));
  $('#input-video').addEventListener('change', uploadVideo);
  $('#btn-publish').addEventListener('click', publishPost);
}

function setCreateType(type) {
  state.createType = type;
  $('#type-visual').classList.toggle('active', type === 'visual');
  $('#type-video').classList.toggle('active', type === 'video');
  $('#visual-options').classList.toggle('hidden', type !== 'visual');
  $('#video-options').classList.toggle('hidden', type !== 'video');
  updatePreview();
}

function updatePreview() {
  const preview = $('#create-preview');
  preview.innerHTML = '';
  if (state.createType === 'video' && state.uploadedVideoUrl) {
    const video = el('video', { src: state.uploadedVideoUrl, controls: '', playsinline: '' });
    video.muted = true;
    preview.style.background = '#000';
    preview.append(video);
  } else if (state.createType === 'video') {
    preview.style.background = 'var(--surface-2)';
    preview.append(el('span', { class: 'preview-emoji' }, '📹'));
  } else {
    preview.style.background = `linear-gradient(135deg, ${state.gradient[0]}, ${state.gradient[1]})`;
    preview.style.backgroundSize = '200% 200%';
    const emoji = el('span', { class: 'preview-emoji' }, $('#input-emoji').value || '✨');
    preview.append(el('div', { class: `post-media anim-${state.animation}`, style: 'position:relative;inset:auto;' },
      el('span', { class: 'visual-emoji', style: 'font-size:72px' }, emoji.textContent)));
  }
}

async function uploadVideo(e) {
  const file = e.target.files[0];
  if (!file) return;
  if (!requireLogin()) return;
  if (file.size > 60 * 1024 * 1024) {
    $('#upload-status').textContent = '❌ Fichier trop volumineux (60 Mo max)';
    return;
  }
  $('#upload-status').textContent = '⏳ Envoi de la vidéo en cours…';
  try {
    const res = await fetch('/api/upload', {
      method: 'POST',
      headers: {
        'Content-Type': file.type || 'video/mp4',
        'Authorization': `Bearer ${state.token}`,
      },
      body: file,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Échec de l’envoi');
    state.uploadedVideoUrl = data.videoUrl;
    $('#upload-status').textContent = '✅ Vidéo prête à être publiée';
    updatePreview();
  } catch (err) {
    $('#upload-status').textContent = `❌ ${err.message}`;
  }
}

async function publishPost() {
  if (!requireLogin()) return;
  const caption = $('#input-caption').value.trim();
  if (!caption) { toast('Ajoute une description ✍️'); return; }
  if (state.createType === 'video' && !state.uploadedVideoUrl) {
    toast('Choisis d’abord un fichier vidéo 📹');
    return;
  }
  const btn = $('#btn-publish');
  btn.disabled = true;
  try {
    await api('/posts', {
      method: 'POST',
      body: {
        type: state.createType,
        caption,
        music: $('#input-music').value.trim(),
        gradient: state.gradient,
        emoji: $('#input-emoji').value.trim() || '✨',
        animation: state.animation,
        videoUrl: state.uploadedVideoUrl,
      },
    });
    toast('Publication en ligne ! 🎉');
    $('#input-caption').value = '';
    $('#input-music').value = '';
    $('#input-video').value = '';
    $('#upload-status').textContent = '';
    state.uploadedVideoUrl = null;
    state.feedTab = 'foryou';
    $$('.feed-tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === 'foryou'));
    await loadFeed();
    showView('feed');
  } catch (err) {
    toast(err.message);
  } finally {
    btn.disabled = false;
  }
}

// ---------- Activité ----------
async function loadActivity() {
  const list = $('#activity-list');
  list.innerHTML = '';
  try {
    const { events } = await api('/activity');
    if (!events.length) {
      list.append(el('p', { class: 'form-hint' }, 'Rien pour le moment. Publie du contenu pour faire réagir la communauté ! 🚀'));
      return;
    }
    for (const ev of events) {
      const text =
        ev.type === 'like' ? el('span', {}, el('b', {}, `@${ev.user.username}`), ' a aimé ta publication') :
        ev.type === 'comment' ? el('span', {}, el('b', {}, `@${ev.user.username}`), ` a commenté : « ${ev.text} »`) :
        el('span', {}, el('b', {}, `@${ev.user.username}`), ' s’est abonné à toi');
      list.append(el('div', { class: 'activity-row', onclick: () => openProfile(ev.user.id) },
        avatarNode(ev.user, 'small'),
        el('div', { class: 'activity-text' }, text, el('span', { class: 'activity-time' }, fmtTime(ev.createdAt))),
        ev.post ? el('span', { class: 'activity-post-emoji' }, ev.post.emoji || '🎬') : null,
      ));
    }
  } catch (err) {
    toast(err.message);
  }
}

// ---------- Profil ----------
function openProfile(userId) {
  state.profileUserId = userId;
  showView('profile');
}

async function loadProfile(userId) {
  if (!userId) return;
  const header = $('#profile-header');
  const grid = $('#profile-posts');
  header.innerHTML = '';
  grid.innerHTML = '';
  try {
    const { user, posts } = await api(`/users/${userId}`);
    const actions = el('div', { class: 'profile-actions' });
    if (user.isMe) {
      actions.append(
        el('button', { class: 'btn-secondary', onclick: editProfile }, 'Modifier le profil'),
        el('button', { class: 'btn-secondary', onclick: logout }, 'Se déconnecter'),
      );
    } else {
      const followBtn = el('button', {
        class: `btn-follow ${user.isFollowing ? 'following' : ''}`,
        style: 'padding:10px 34px;font-size:15px',
        onclick: (e) => toggleFollow(user, e.currentTarget),
      }, user.isFollowing ? 'Abonné ✓' : 'S’abonner');
      actions.append(followBtn);
    }

    header.append(el('div', { class: 'profile-top' },
      avatarNode(user, 'large'),
      el('div', {},
        el('div', { class: 'profile-name' }, user.displayName, user.verified ? ' ✔' : ''),
        el('div', { class: 'profile-handle' }, `@${user.username}`),
      ),
      el('div', { class: 'profile-stats' },
        el('div', { class: 'stat' }, el('b', {}, fmtCount(user.following)), el('span', {}, 'Abonnements')),
        el('div', { class: 'stat' }, el('b', {}, fmtCount(user.followers)), el('span', {}, 'Abonnés')),
        el('div', { class: 'stat' }, el('b', {}, fmtCount(user.totalLikes)), el('span', {}, 'J’aime')),
      ),
      user.bio ? el('p', { class: 'profile-bio' }, user.bio) : null,
      actions,
    ));

    renderPostGrid(grid, posts);
  } catch (err) {
    toast(err.message);
  }
}

async function editProfile() {
  const displayName = prompt('Nom affiché :', state.me.displayName);
  if (displayName === null) return;
  const bio = prompt('Bio :', state.me.bio || '');
  if (bio === null) return;
  const avatarEmoji = prompt('Emoji d’avatar :', state.me.avatarEmoji);
  if (avatarEmoji === null) return;
  try {
    const { user } = await api('/me', { method: 'PATCH', body: { displayName, bio, avatarEmoji } });
    state.me = user;
    toast('Profil mis à jour ✨');
    loadProfile(user.id);
  } catch (err) {
    toast(err.message);
  }
}

// ---------- Authentification ----------
let authMode = 'login';

function openAuthModal() {
  $('#auth-modal').classList.remove('hidden');
  $('#auth-error').textContent = '';
}

function closeAuthModal() {
  $('#auth-modal').classList.add('hidden');
}

function setAuthMode(mode) {
  authMode = mode;
  $('#auth-title').textContent = mode === 'login' ? 'Connexion à VibeClip' : 'Créer un compte VibeClip';
  $('#auth-submit').textContent = mode === 'login' ? 'Se connecter' : 'S’inscrire';
  $('#auth-toggle').textContent = mode === 'login' ? 'Pas encore de compte ? S’inscrire' : 'Déjà un compte ? Se connecter';
  $('#auth-displayname').classList.toggle('hidden', mode === 'login');
  $('#auth-password').autocomplete = mode === 'login' ? 'current-password' : 'new-password';
  $('#auth-error').textContent = '';
}

$('#auth-toggle').addEventListener('click', () => setAuthMode(authMode === 'login' ? 'register' : 'login'));
$('#auth-close').addEventListener('click', closeAuthModal);
$('#auth-modal .modal-backdrop').addEventListener('click', closeAuthModal);

$('#auth-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const username = $('#auth-username').value.trim();
  const password = $('#auth-password').value;
  const displayName = $('#auth-displayname').value.trim();
  try {
    const path = authMode === 'login' ? '/auth/login' : '/auth/register';
    const { token, user } = await api(path, { method: 'POST', body: { username, password, displayName } });
    state.token = token;
    state.me = user;
    localStorage.setItem('vibeclip_token', token);
    closeAuthModal();
    toast(`Bienvenue, ${user.displayName} ! 👋`);
    loadFeed();
  } catch (err) {
    $('#auth-error').textContent = err.message;
  }
});

function logout() {
  state.token = null;
  state.me = null;
  state.profileUserId = null;
  localStorage.removeItem('vibeclip_token');
  toast('À bientôt ! 👋');
  state.feedTab = 'foryou';
  $$('.feed-tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === 'foryou'));
  showView('feed');
  loadFeed();
}

// ---------- Démarrage ----------
async function init() {
  initCreateView();
  updatePreview();

  if (state.token) {
    try {
      const { user } = await api('/me');
      state.me = user;
    } catch {
      state.token = null;
      localStorage.removeItem('vibeclip_token');
    }
  }

  await loadFeed();

  // Ouverture directe d'une publication partagée (?post=id)
  const sharedId = new URLSearchParams(location.search).get('post');
  if (sharedId) {
    const card = $(`.post-card[data-post-id="${sharedId}"]`);
    card?.scrollIntoView();
  }

  if (!state.me) setTimeout(openAuthModal, 800);
}

init();
