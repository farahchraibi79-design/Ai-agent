// Small-step XPBD cloth: distance constraints (stretch, shear), linear bending, body contact with friction, self contact, wind.
// Built on demand by cloth.py: cc -O3 -march=native -ffast-math -shared -fPIC
#include <math.h>
#include <stdlib.h>
#include <string.h>
typedef double D;
typedef struct { D x, y, z; } V3;
static inline V3 sub(V3 a, V3 b) { return (V3){a.x - b.x, a.y - b.y, a.z - b.z}; }
static inline V3 add(V3 a, V3 b, D k) { return (V3){a.x + b.x * k, a.y + b.y * k, a.z + b.z * k}; }
static inline D dot(V3 a, V3 b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
static inline V3 cross(V3 a, V3 b) { return (V3){a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
static inline D clampd(D v, D a, D b) { return v < a ? a : v > b ? b : v; }

static V3 closest(V3 p, V3 a, V3 b, V3 c, D *u, D *v, D *w) {  // Ericson, closest point on a triangle
  V3 ab = sub(b, a), ac = sub(c, a), ap = sub(p, a); D d1 = dot(ab, ap), d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) { *u = 1; *v = *w = 0; return a; }
  V3 bp = sub(p, b); D d3 = dot(ab, bp), d4 = dot(ac, bp); if (d3 >= 0 && d4 <= d3) { *v = 1; *u = *w = 0; return b; }
  D vc = d1 * d4 - d3 * d2; if (vc <= 0 && d1 >= 0 && d3 <= 0) { D t = d1 / (d1 - d3); *u = 1 - t; *v = t; *w = 0; return add(a, ab, t); }
  V3 cp = sub(p, c); D d5 = dot(ab, cp), d6 = dot(ac, cp); if (d6 >= 0 && d5 <= d6) { *w = 1; *u = *v = 0; return c; }
  D vb = d5 * d2 - d1 * d6; if (vb <= 0 && d2 >= 0 && d6 <= 0) { D t = d2 / (d2 - d6); *u = 1 - t; *v = 0; *w = t; return add(a, ac, t); }
  D va = d3 * d6 - d5 * d4; if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { D t = (d4 - d3) / (d4 - d3 + d5 - d6); *u = 0; *v = 1 - t; *w = t; return add(b, sub(c, b), t); }
  D k = 1 / (va + vb + vc); *v = vb * k; *w = vc * k; *u = 1 - *v - *w; return add(add(a, ab, *v), ac, *w);
}

typedef struct { D h; V3 o; int n[3]; int *start, *item; const V3 *v, *nrm; const int *t; int nt; } Grid;
static int cell(const Grid *g, V3 p) {
  int i = (int)floor((p.x - g->o.x) / g->h), j = (int)floor((p.y - g->o.y) / g->h), k = (int)floor((p.z - g->o.z) / g->h);
  if (i < 0 || j < 0 || k < 0 || i >= g->n[0] || j >= g->n[1] || k >= g->n[2]) return -1; return (i * g->n[1] + j) * g->n[2] + k;
}
static void grid_build(Grid *g, const V3 *v, const V3 *nrm, int nv, const int *t, int nt, D h, D reach) {
  V3 lo = v[0], hi = v[0]; for (int i = 0; i < nv; i++) { if (v[i].x < lo.x) lo.x = v[i].x; if (v[i].y < lo.y) lo.y = v[i].y; if (v[i].z < lo.z) lo.z = v[i].z; if (v[i].x > hi.x) hi.x = v[i].x; if (v[i].y > hi.y) hi.y = v[i].y; if (v[i].z > hi.z) hi.z = v[i].z; }
  g->h = h; g->o = (V3){lo.x - reach, lo.y - reach, lo.z - reach}; g->n[0] = (int)((hi.x - lo.x + 2 * reach) / h) + 1; g->n[1] = (int)((hi.y - lo.y + 2 * reach) / h) + 1; g->n[2] = (int)((hi.z - lo.z + 2 * reach) / h) + 1; g->v = v; g->nrm = nrm; g->t = t; g->nt = nt;
  int nc = g->n[0] * g->n[1] * g->n[2]; g->start = calloc(nc + 1, sizeof(int)); g->item = NULL;
  for (int pass = 0; pass < 2; pass++) {
    for (int i = 0; i < nt; i++) { V3 a = v[t[3 * i]], b = v[t[3 * i + 1]], c = v[t[3 * i + 2]]; D q[6] = {fmin(a.x, fmin(b.x, c.x)), fmin(a.y, fmin(b.y, c.y)), fmin(a.z, fmin(b.z, c.z)), fmax(a.x, fmax(b.x, c.x)), fmax(a.y, fmax(b.y, c.y)), fmax(a.z, fmax(b.z, c.z))};
      int i0 = (q[0] - reach - g->o.x) / h, j0 = (q[1] - reach - g->o.y) / h, k0 = (q[2] - reach - g->o.z) / h, i1 = (q[3] + reach - g->o.x) / h, j1 = (q[4] + reach - g->o.y) / h, k1 = (q[5] + reach - g->o.z) / h;
      if (i0 < 0) i0 = 0; if (j0 < 0) j0 = 0; if (k0 < 0) k0 = 0; if (i1 >= g->n[0]) i1 = g->n[0] - 1; if (j1 >= g->n[1]) j1 = g->n[1] - 1; if (k1 >= g->n[2]) k1 = g->n[2] - 1;
      for (int x = i0; x <= i1; x++) for (int y = j0; y <= j1; y++) for (int z = k0; z <= k1; z++) { int c2 = (x * g->n[1] + y) * g->n[2] + z; if (!pass) g->start[c2 + 1]++; else g->item[g->start[c2]++] = i; } }
    if (!pass) { for (int i = 0; i < nc; i++) g->start[i + 1] += g->start[i]; g->item = malloc(sizeof(int) * (g->start[nc] + 1)); }
    else { for (int i = nc; i > 0; i--) g->start[i] = g->start[i - 1]; g->start[0] = 0; }
  }
}
static int grid_near(const Grid *g, V3 p, V3 *q, V3 *n, D *dist) {
  int c = cell(g, p); if (c < 0) return 0; D best = 1e18; V3 bq = p, bn = {0, 1, 0};
  for (int i = g->start[c]; i < g->start[c + 1]; i++) { const int *t = g->t + 3 * g->item[i]; D u, v, w; V3 s = closest(p, g->v[t[0]], g->v[t[1]], g->v[t[2]], &u, &v, &w), d = sub(p, s); D e = dot(d, d);
    if (e < best) { best = e; bq = s; V3 a = g->nrm[t[0]], b = g->nrm[t[1]], c3 = g->nrm[t[2]]; bn = (V3){a.x * u + b.x * v + c3.x * w, a.y * u + b.y * v + c3.y * w, a.z * u + b.z * v + c3.z * w}; } }
  if (best > 1e17) return 0; D l = sqrt(dot(bn, bn)) + 1e-12; bn = (V3){bn.x / l, bn.y / l, bn.z / l}; *q = bq; *n = bn; *dist = dot(sub(p, bq), bn); return 1;
}

// p: dt, substeps, gravity xyz, damping /s, compliance stretch/shear/bend, contact offset, friction, self radius, wind xyz, wind k, pin compliance
void cloth(V3 *x, const V3 *x0, const D *im, const D *pin, int n, const int *e, const D *rest, const D *comp, int ne, const int *b3, int nb, const D *bcomp, const int *q, int nq,
           const V3 *bv, const V3 *bn, int nbv, const int *bt, int nbt, const V3 *pat, const D *p, int steps, V3 *vel) {
  D dt = p[0]; int sub_n = (int)p[1]; V3 G = {p[2], p[3], p[4]}, W = {p[10], p[11], p[12]}; D h = dt / sub_n, damp = exp(-p[5] * h), off = p[6], mu = p[7], sr = p[8], pinc = p[9], wk = p[13];
  Grid g; grid_build(&g, bv, bn, nbv, bt, nbt, .02, .03); V3 *prev = malloc(sizeof(V3) * n), *cq = malloc(sizeof(V3) * n), *cn = malloc(sizeof(V3) * n), *nm = malloc(sizeof(V3) * n); int *hit = calloc(n, sizeof(int));
  int hs = 1 << 17; int *head = malloc(sizeof(int) * hs), *next = malloc(sizeof(int) * n); int cap = n * 24, np = 0; int *pair = malloc(sizeof(int) * 2 * cap); D ch = sr * 1.6;
  for (int s = 0; s < steps * sub_n; s++) {
    if (s % 6 == 0) { for (int i = 0; i < n; i++) { D d; hit[i] = grid_near(&g, x[i], &cq[i], &cn[i], &d) && d < .02 && d > -.03; }
      memset(nm, 0, sizeof(V3) * n); for (int i = 0; i < nq; i++) { const int *f = q + 4 * i; V3 c = cross(sub(x[f[2]], x[f[0]]), sub(x[f[3]], x[f[1]])); for (int k = 0; k < 4; k++) nm[f[k]] = add(nm[f[k]], c, .125); } }
    if (sr > 0 && s % 12 == 0) { np = 0; memset(head, -1, sizeof(int) * hs);
      #define HASH(i, j, k) (((unsigned)((i) * 73856093) ^ (unsigned)((j) * 19349663) ^ (unsigned)((k) * 83492791)) & (hs - 1))
      for (int i = 0; i < n; i++) { int a = floor(x[i].x / ch), b = floor(x[i].y / ch), c = floor(x[i].z / ch); unsigned k = HASH(a, b, c);
        for (int da = -1; da <= 1; da++) for (int db = -1; db <= 1; db++) for (int dc = -1; dc <= 1; dc++) for (int j = head[HASH(a + da, b + db, c + dc)]; j >= 0; j = next[j]) { V3 d = sub(x[i], x[j]); if (dot(d, d) < ch * ch && np < cap) { V3 r = sub(pat[i], pat[j]); if (dot(r, r) > 4 * sr * sr) { pair[2 * np] = i; pair[2 * np++ + 1] = j; } } }
        next[i] = head[k]; head[k] = i; } }
    for (int i = 0; i < n; i++) { prev[i] = x[i]; if (im[i] == 0) continue; V3 a = G; if (wk > 0) { D f = wk * dot(W, nm[i]) * im[i]; D l = sqrt(dot(nm[i], nm[i])) + 1e-9; a = add(a, nm[i], f / l); } vel[i] = add((V3){vel[i].x * damp, vel[i].y * damp, vel[i].z * damp}, a, h); x[i] = add(x[i], vel[i], h); }
    for (int k = 0; k < ne; k++) { int c = (s & 1) ? ne - 1 - k : k; int a = e[2 * c], b = e[2 * c + 1]; D w = im[a] + im[b]; if (w == 0) continue; V3 d = sub(x[a], x[b]); D l = sqrt(dot(d, d)) + 1e-12, C = l - rest[c]; D lam = -C / (w + comp[c] / (h * h)) / l; x[a] = add(x[a], d, lam * im[a]); x[b] = add(x[b], d, -lam * im[b]); }
    for (int k = 0; k < nb; k++) { int kk = (s & 1) ? nb - 1 - k : k; const int *b = b3 + 3 * kk; D w = im[b[0]] + 4 * im[b[1]] + im[b[2]]; if (w == 0) continue; V3 c = add(add(x[b[0]], x[b[1]], -2), x[b[2]], 1); D lam = -1 / (w + bcomp[kk] / (h * h)); x[b[0]] = add(x[b[0]], c, lam * im[b[0]]); x[b[1]] = add(x[b[1]], c, -2 * lam * im[b[1]]); x[b[2]] = add(x[b[2]], c, lam * im[b[2]]); }
    for (int i = 0; i < n; i++) if (pin[i] > 0 && im[i] > 0) { D k = 1 / (1 + pinc / (pin[i] * h * h) * (1 / im[i])); x[i] = add(x[i], sub(x0[i], x[i]), k); }
    for (int k = 0; k < np; k++) { int a = pair[2 * k], b = pair[2 * k + 1]; D w = im[a] + im[b]; if (w == 0) continue; V3 d = sub(x[a], x[b]); D l2 = dot(d, d); if (l2 >= sr * sr) continue; D l = sqrt(l2) + 1e-9, lam = .5 * (sr - l) / (w * l); x[a] = add(x[a], d, lam * im[a]); x[b] = add(x[b], d, -lam * im[b]); }
    for (int i = 0; i < n; i++) if (hit[i] && im[i] > 0) { D d = dot(sub(x[i], cq[i]), cn[i]) - off; if (d < 0) { D c = d < -.004 ? -.004 : d; x[i] = add(x[i], cn[i], -c); V3 m = sub(x[i], prev[i]); m = add(m, cn[i], -dot(m, cn[i])); D l = sqrt(dot(m, m)) + 1e-12, f = fmin(mu * -c / l, 1); x[i] = add(x[i], m, -f); } }
    D vm = .25 * .008 / h; for (int i = 0; i < n; i++) if (im[i] > 0) { vel[i] = sub(x[i], prev[i]); D l = sqrt(dot(vel[i], vel[i])) / h, k = 1 / h; if (l > vm) k *= vm / l; vel[i] = (V3){vel[i].x * k, vel[i].y * k, vel[i].z * k}; }
  }
  free(g.start); free(g.item); free(prev); free(cq); free(cn); free(nm); free(hit); free(head); free(next); free(pair);
}

// Closest surface point for many query points: triangle index (-1 when out of reach), barycentrics, point, normal, signed distance.
void locate(const V3 *p, int n, const V3 *bv, const V3 *bn, int nbv, const int *bt, int nbt, D reach, int *tri, V3 *bary, V3 *q, V3 *nn, D *dist) {
  Grid g; grid_build(&g, bv, bn, nbv, bt, nbt, fmax(.012, reach * .5), reach);
  for (int i = 0; i < n; i++) {
    int c = cell(&g, p[i]); tri[i] = -1; q[i] = p[i]; nn[i] = (V3){0, 0, 0}; dist[i] = 1e3; if (c < 0) continue; D best = 1e18;
    for (int k = g.start[c]; k < g.start[c + 1]; k++) { const int *t = bt + 3 * g.item[k]; D u, v, w; V3 s = closest(p[i], bv[t[0]], bv[t[1]], bv[t[2]], &u, &v, &w), d = sub(p[i], s); D e = dot(d, d); if (e < best) { best = e; tri[i] = g.item[k]; bary[i] = (V3){u, v, w}; q[i] = s; } }
    if (tri[i] < 0) continue; const int *t = bt + 3 * tri[i]; V3 m = {0, 0, 0}; m = add(add(add(m, bn[t[0]], bary[i].x), bn[t[1]], bary[i].y), bn[t[2]], bary[i].z); D l = sqrt(dot(m, m)) + 1e-12; m = (V3){m.x / l, m.y / l, m.z / l}; nn[i] = m; V3 d = sub(p[i], q[i]); dist[i] = dot(d, m) < 0 ? -sqrt(best) : sqrt(best);
  }
  free(g.start); free(g.item);
}

// Cosine-weighted ambient occlusion with a soft reach: ray hits closer than `far` darken by 1 - (d / far)^2.
void occlusion(const V3 *p, const V3 *n, int np, const V3 *bv, const V3 *bn, int nbv, const int *bt, int nbt, const V3 *dir, int nd, D far, D eps, D *out) {
  Grid g; { D e = 0; for (int i = 0; i < nbt; i += 1 + nbt / 2000) { V3 q = sub(bv[bt[3 * i]], bv[bt[3 * i + 1]]); e += sqrt(dot(q, q)); } e /= nbt / (1 + nbt / 2000) + 1; grid_build(&g, bv, bn, nbv, bt, nbt, fmin(.02, fmax(.004, e * 2.2)), .0005); } int *mark = malloc(sizeof(int) * nbt); memset(mark, -1, sizeof(int) * nbt); int stamp = 0;
  for (int i = 0; i < np; i++) {
    V3 N = n[i], a = fabs(N.y) < .9 ? (V3){0, 1, 0} : (V3){1, 0, 0}, T = cross(a, N); D l = sqrt(dot(T, T)) + 1e-12; T = (V3){T.x / l, T.y / l, T.z / l}; V3 B = cross(N, T); D sum = 0; unsigned rot = (unsigned)i * 2654435761u; D ca = cos(rot * 1.4629e-9), sa = sin(rot * 1.4629e-9);
    for (int k = 0; k < nd; k++) {
      D dx = dir[k].x * ca - dir[k].y * sa, dy = dir[k].x * sa + dir[k].y * ca; V3 d = add(add(add((V3){0, 0, 0}, T, dx), B, dy), N, dir[k].z), o = add(p[i], N, eps); D best = far; stamp++;
      // 3D DDA through the grid
      D r[3] = {(o.x - g.o.x) / g.h, (o.y - g.o.y) / g.h, (o.z - g.o.z) / g.h}, w[3] = {d.x / g.h, d.y / g.h, d.z / g.h}, tm[3], td[3]; int ix[3], st[3], out_ = 0;
      { D te = 0; for (int j = 0; j < 3; j++) { D lo = 0, hi = g.n[j]; if (r[j] < lo && w[j] > 0) te = fmax(te, (lo - r[j]) / w[j] + 1e-6); else if (r[j] > hi && w[j] < 0) te = fmax(te, (hi - r[j]) / w[j] + 1e-6); } for (int j = 0; j < 3; j++) { D q = r[j] + w[j] * te; ix[j] = (int)floor(q); if (ix[j] < 0 || ix[j] >= g.n[j]) out_ = 1; st[j] = w[j] > 0 ? 1 : -1; td[j] = fabs(w[j]) < 1e-12 ? 1e18 : fabs(1 / w[j]); tm[j] = fabs(w[j]) < 1e-12 ? 1e18 : ((w[j] > 0 ? ix[j] + 1 - r[j] : ix[j] - r[j]) / w[j]); } }
      while (!out_) { int c = (ix[0] * g.n[1] + ix[1]) * g.n[2] + ix[2], ax = tm[0] < tm[1] ? (tm[0] < tm[2] ? 0 : 2) : (tm[1] < tm[2] ? 1 : 2);
        for (int m = g.start[c]; m < g.start[c + 1]; m++) { int t = g.item[m]; if (mark[t] == stamp) continue; mark[t] = stamp; const int *f = bt + 3 * t; V3 e1 = sub(bv[f[1]], bv[f[0]]), e2 = sub(bv[f[2]], bv[f[0]]), h = cross(d, e2); D det = dot(e1, h); if (fabs(det) < 1e-14) continue; V3 q = sub(o, bv[f[0]]); D u = dot(q, h) / det; if (u < 0 || u > 1) continue; V3 rr = cross(q, e1); D v = dot(d, rr) / det; if (v < 0 || u + v > 1) continue; D tt = dot(e2, rr) / det; if (tt > 0 && tt < best) best = tt; }
        if (tm[ax] > best) break; ix[ax] += st[ax]; tm[ax] += td[ax]; if (ix[ax] < 0 || ix[ax] >= g.n[ax]) break; }
      if (best < far) sum += 1 - (best / far) * (best / far);
    }
    out[i] = 1 - sum / nd;
  }
  free(g.start); free(g.item); free(mark);
}
