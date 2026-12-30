/* The heavy loops of a mountain that loads, for www/src/core/jobs/ground.js. Same arithmetic as the JavaScript they stand for (core/heightcodec.js, core/mapdecode.js,
   world/relief.js, world/terrain/rtin.js), in double precision and in the same order: tests/ground.test.mjs compares them bit by bit. Built by tools/wasm/build.sh. */
typedef unsigned char u8; typedef unsigned short u16; typedef unsigned int u32; typedef int i32;
#define EXPORT(n) __attribute__((export_name(n), visibility("default")))
__attribute__((import_module("m"), import_name("sin"))) double jsin(double);
#define CONTEXTS 16
#define SYMBOLS 60
#define DIRECT 40
#define SCALE 12
static u16 Fq[CONTEXTS * 64], Cm[CONTEXTS * 64], CTX[256]; static u8 S[CONTEXTS << SCALE];
static inline u32 rd32(const u8 *p) { u32 v; __builtin_memcpy(&v, p, 4); return v; }
static inline u32 rd16(const u8 *p) { u16 v; __builtin_memcpy(&v, p, 2); return v; }
EXPORT("contexts") u16 *contexts(void) { return CTX; }

/* raw file -> heights (out, metres) or, when rgba is given, three planes of 32 levels into the channels of a picture. tmp: 5 rows of w + 5 ints */
EXPORT("rows") void rows(const u8 *raw, float *out, u8 *rgba, double min, double q, i32 *tmp) {
  i32 w = rd32(raw + 4), h = rd32(raw + 8), first = (i32)rd32(raw + 12); const signed char *cf = (const signed char *)raw + 16; const i32 cW = cf[0], cN = cf[1], cNW = cf[2], cNE = cf[3], cWW = cf[4], cNN = cf[5];
  const u8 *o = raw + 24; for (int c = 0; c < CONTEXTS; c++) for (int s = 0, a = 0; s < SYMBOLS; s++, o += 2) { u32 f = rd16(o); Fq[c * 64 + s] = f; Cm[c * 64 + s] = a; for (u32 k = 0; k < f; k++) S[(c << SCALE) + a + k] = s; a += f; }
  u32 nw = rd32(o); i32 x = (i32)rd32(o + 8); const u8 *words = o + 12, *bits = words + nw * 2; u32 b = 0; const i32 n = w + 5;
  i32 *r1 = tmp, *r2 = tmp + n, *cur = tmp + 2 * n, *e1 = tmp + 3 * n, *e = tmp + 4 * n; for (i32 i = 0; i < n; i++) { r1[i] = r2[i] = first; cur[i] = e1[i] = e[i] = 0; }
  const i32 hp = rgba ? h / 3 : h;
  for (i32 j = 0; j < h; j++) {
    i32 W = r1[2], WW = W, eW = 0; cur[0] = cur[1] = W;
    for (i32 i = 2; i < w + 2; i++) {
      i32 m = eW + e1[i - 1] + e1[i], c = CTX[m > 255 ? 255 : m], t = x & ((1 << SCALE) - 1), s = S[(c << SCALE) + t], k = c * 64 + s; x = (i32)Fq[k] * (x >> SCALE) + t - Cm[k]; if (x < 32768) { x = (x << 16) | rd16(words); words += 2; }
      i32 z = s; if (s >= DIRECT) { i32 nn = s - DIRECT; u32 u = nn ? (u32)((((unsigned long long)rd32(bits + (b >> 5) * 4 + 4) << 32) | rd32(bits + (b >> 5) * 4)) >> (b & 31)) & ((1u << nn) - 1) : 0; z = DIRECT - 1 + ((1 << nn) | u); b += nn; }
      i32 r = (i32)((u32)z >> 1) ^ -(z & 1), N = r1[i], g = W * cW + N * cN + r1[i - 1] * cNW + r1[i + 1] * cNE + WW * cWW + r2[i] * cNN; WW = W; W = ((g + 8) >> 4) + r; cur[i] = W; e[i - 1] = eW = r < 0 ? -r : r;
    }
    cur[w + 2] = W; e[w] = eW;
    if (rgba) { i32 c = j / hp; u8 *p = rgba + (j - c * hp) * w * 4 + c; for (i32 i = 0; i < w; i++, p += 4) *p = (u8)(cur[i + 2] * 255 / 31.0 + 0.5); }
    else { float *p = out + j * w; for (i32 i = 0; i < w; i++) p[i] = (float)(min + cur[i + 2] * q); }
    i32 *t = r2; r2 = r1; r1 = cur; cur = t; t = e1; e1 = e; e = t;
  }
}

/* mapdecode.double() then the main loop of relief.applyRelief(), row by row. rowbuf: 3 rows of 2 w floats. cols, colf: per column, from JavaScript. Returns 1 when there are moguls to add */
static void line(const float *a, i32 w, float *t) {
  for (i32 i = 0; i < w; i++) { const double p = a[i ? i - 1 : 0], m = a[i], n = a[i + 1 < w ? i + 1 : w - 1]; t[2 * i] = (float)((p + 6 * m + n) / 8); t[2 * i + 1] = (float)((m + n) / 2); }
}
EXPORT("ground") i32 ground(const float *base, i32 bw, i32 bh, float *out, float *rowbuf, const u8 *m, i32 mw, i32 mh, const i32 *cols, const float *colf, const float *soft, const float *hard, const float *slow, i32 lw, double x0, double z0, double res) {
  const i32 w = 2 * bw, h = 2 * bh; const double sy = (double)mh / h; i32 any = 0; float *R[3] = { rowbuf, rowbuf + w, rowbuf + 2 * w }; line(base, bw, R[1]); line(base, bw, R[0]); line(base + (bh > 1 ? bw : 0), bw, R[2]);
  for (i32 j = 0; j < h; j++) {
    float *data = out + (long)j * w; if (j && !(j & 1)) { float *t = R[0]; R[0] = R[1]; R[1] = R[2]; R[2] = t; i32 n = (j >> 1) + 1; line(base + (long)(n < bh ? n : bh - 1) * bw, bw, t); }
    if (j & 1) for (i32 i = 0; i < w; i++) data[i] = (float)(((double)R[1][i] + R[2][i]) / 2); else for (i32 i = 0; i < w; i++) data[i] = (float)(((double)R[0][i] + 6 * (double)R[1][i] + R[2][i]) / 8);
    double v = (j + 0.5) * sy - 0.5; v = v < mh - 1.001 ? v : mh - 1.001; v = v > 0 ? v : 0; const i32 r = (i32)v; const double f = v - r, f1 = 1 - f, z = z0 + j * res; const u8 *A = m + (long)r * mw * 4, *B = A + mw * 4;
    const double lj = j * res / 16; const i32 j1 = (i32)lj; const double fj = lj - j1, fj1 = 1 - fj; const i32 row = ((i32)__builtin_floor(z + 0.5) & 511) * 512;
    for (i32 i = 0; i < w; i++) {
      const u8 *a = A + cols[i] * 4, *b = B + cols[i] * 4; const double e = colf[i], e1 = 1 - e;
      const double piste = ((a[0] * e1 + a[4] * e) * f1 + (b[0] * e1 + b[4] * e) * f) / 255, mogul = ((a[1] * e1 + a[5] * e) * f1 + (b[1] * e1 + b[5] * e) * f) / 255, rock = ((a[2] * e1 + a[6] * e) * f1 + (b[2] * e1 + b[6] * e) * f) / 255, x = x0 + i * res, off = 1 - piste;
      const double li = i * res / 16; const i32 i1 = (i32)li; const double fi = li - i1, fi1 = 1 - fi; const float *q = slow + j1 * lw + i1; const double amp = (q[0] * fi1 + q[1] * fi) * fj1 + (q[lw] * fi1 + q[lw + 1] * fi) * fj;
      const i32 xi = row + ((i32)__builtin_floor(x + 0.5) & 511); double d = 0;
      if (off > 0.003) { d = off * (1 - 0.6 * rock) * amp * soft[xi]; if (rock > 0.01) d += off * rock * hard[xi]; d += 0.9 * piste * off * (0.55 + 0.45 * amp); }
      if (piste > 0.01) d += piste * 0.16 * (amp - 0.85) + piste * 0.07 * jsin((x * 0.6 + z * 0.8) * 0.21 + 3 * amp);
      data[i] = (float)(data[i] + d); if (mogul > 0.02) any = 1;
    }
  }
  return any;
}

/* rtin.rtin() for the two meshes of build.meshes(): the tolerance grows with the distance from the near map (rect). kind 0: far grid, 1: outer grid */
static double RX0, RZ0, RX1, RZ1, GX, GZ, GR, DET, BX0, BZ0, BX1, BZ1; static i32 KIND, SIZE; static const float *H; static float *E; static u32 *T, NT, CAP;
EXPORT("frame") void frame(i32 kind, double x0, double z0, double res, double detail, double rx0, double rz0, double rx1, double rz1, double bx0, double bz0, double bx1, double bz1) { KIND = kind; GX = x0; GZ = z0; GR = res; DET = detail; RX0 = rx0; RZ0 = rz0; RX1 = rx1; RZ1 = rz1; BX0 = bx0; BZ0 = bz0; BX1 = bx1; BZ1 = bz1; }
static inline double out1(double v, double a, double b) { return v < a ? a - v : v > b ? v - b : 0; }
static inline i32 in(double x, double z, double m) { return x > BX0 + m && x < BX1 - m && z > BZ0 + m && z < BZ1 - m; }
static inline double tolerance(double i, double j) {
  const double x = GX + i * GR, z = GZ + j * GR; if (in(x, z, KIND ? 1200 : 2 * GR)) return 1e9; const double a = out1(x, RX0, RX1), b = out1(z, RZ0, RZ1), d = __builtin_sqrt(a * a + b * b), t = d * DET;
  return KIND ? (t > 4 ? t : 4) : d < 2.5 * GR ? 1e-6 : t > 1 ? t : 1;
}
static inline i32 keep(double i, double j) { return !in(GX + i * GR, GZ + j * GR, KIND ? 700 : GR); }
#define UP(e, v) { const double q_ = (v); if (q_ > e) e = q_; }
static void emit(i32 ax, i32 ay, i32 bx, i32 by, i32 cx, i32 cy) {
  const i32 mx = (ax + bx) >> 1, my = (ay + by) >> 1, dx = ax - cx, dy = ay - cy;
  if ((dx < 0 ? -dx : dx) + (dy < 0 ? -dy : dy) > 1 && E[my * SIZE + mx] > 1) { emit(cx, cy, ax, ay, mx, my); emit(bx, by, cx, cy, mx, my); return; }
  if (!keep((ax + bx + cx) / 3.0, (ay + by + cy) / 3.0)) return;
  if (NT + 3 > CAP) { __builtin_wasm_memory_grow(0, 64); CAP += 64 * 16384; }
  T[NT++] = ay * SIZE + ax; T[NT++] = by * SIZE + bx; T[NT++] = cy * SIZE + cx;
}
/* err: size x size floats, zero. tris: everything from there to the end of the memory. Returns the number of indices; they are node numbers until index() */
EXPORT("rtin") u32 rtin(i32 size, const float *h, float *err, u32 *tris) {
  const i32 tile = size - 1; SIZE = size; H = h; E = err; T = tris; NT = 0; CAP = (u32)(__builtin_wasm_memory_size(0) * 65536u - (u32)tris) / 4;
  for (i32 s = 1; s <= tile / 2; s *= 2) {
    const i32 q = s / 2, dy = s * size, d2 = q * size;
    for (i32 y = 0; y <= tile; y += s) for (i32 odd = (y / s) & 1, x = odd ? 0 : s; x <= tile; x += 2 * s) {
      const i32 k = y * size + x; double e = __builtin_fabs((odd ? (double)h[k - dy] + h[k + dy] : (double)h[k - s] + h[k + s]) / 2 - h[k]) / tolerance(x, y);
      if (q >= 1) { if (y > 0) { if (x > 0) UP(e, err[k - d2 - q]) if (x < tile) UP(e, err[k - d2 + q]) } if (y < tile) { if (x > 0) UP(e, err[k + d2 - q]) if (x < tile) UP(e, err[k + d2 + q]) } }
      err[k] = (float)e;
    }
    for (i32 y = s; y < tile; y += 2 * s) for (i32 x = s; x < tile; x += 2 * s) {
      const i32 k = y * size + x, same = (((x - s) / (2 * s)) & 1) == (((y - s) / (2 * s)) & 1); const double m = same ? (double)h[k - dy - s] + h[k + dy + s] : (double)h[k - dy + s] + h[k + dy - s];
      double e = __builtin_fabs(m / 2 - h[k]) / tolerance(x, y); UP(e, err[k - s]) UP(e, err[k + s]) UP(e, err[k - dy]) UP(e, err[k + dy]) err[k] = (float)e;
    }
  }
  emit(0, 0, tile, tile, tile, 0); emit(tile, tile, 0, 0, 0, tile); return NT;
}
/* Numbers the vertices in the order of their first use. index: size x size words, zero (err may serve again). verts: room for nt words. Returns their number; verts are node numbers */
EXPORT("index") u32 number(u32 *index, u32 *tris, u32 nt, u32 *verts) { u32 n = 0; for (u32 t = 0; t < nt; t++) { const u32 k = tris[t]; if (!index[k]) { verts[n++] = k; index[k] = n; } tris[t] = index[k] - 1; } return n; }
