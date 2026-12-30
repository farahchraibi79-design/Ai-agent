/* SIMD version of www/src/core/jobs/astc.js (same layouts, same choices): see there for the format. Built by tools/wasm/build.sh into www/src/core/jobs/astc.wasm.
   encode(px, w, h, kind, out)   kind 0 rgb, 1 rgba, 2 rgbx, 3 la      halve(px, w, h, srgb, channels, out)      init() once */
#include <wasm_simd128.h>
typedef unsigned char u8; typedef unsigned int u32; typedef unsigned long long u64; typedef v128_t v4;
#define EXPORT(n) __attribute__((export_name(n), visibility("default")))
#define F(x) wasm_f32x4_splat(x)
#define ADD wasm_f32x4_add
#define SUB wasm_f32x4_sub
#define MUL wasm_f32x4_mul

static u8 Q48[256], U48[48], GAM[4097], SHADOW[1024]; static unsigned short LIN[256]; static short TRIT[243];
static inline float sq(float x) { return __builtin_sqrtf(x); }
static inline float hsum(v4 a) { return wasm_f32x4_extract_lane(a, 0) + wasm_f32x4_extract_lane(a, 1) + wasm_f32x4_extract_lane(a, 2) + wasm_f32x4_extract_lane(a, 3); }
static inline u32 byte_(float v) { return v < 0 ? 0 : v > 255 ? 255 : (u32)(v + 0.5f); }
static inline float ab(float x) { return x < 0 ? -x : x; }

/* tables that JavaScript fills in: pointers to LIN (256 u16), GAM (4097 u8), SHADOW (1024 u8) */
EXPORT("tables") void *tables(int i) { return i == 0 ? (void *)LIN : i == 1 ? (void *)GAM : (void *)SHADOW; }
EXPORT("init") void init(void) {
  for (int i = 0; i < 243; i++) TRIT[i] = -1;
  for (int T = 255; T >= 0; T--) {
    int C, t0, t1, t2, t3, t4; if (((T >> 2) & 7) == 7) { C = (((T >> 5) & 7) << 2) | (T & 3); t4 = t3 = 2; } else { C = T & 31; if (((T >> 5) & 3) == 3) { t4 = 2; t3 = T >> 7; } else { t4 = T >> 7; t3 = (T >> 5) & 3; } }
    if ((C & 3) == 3) { t2 = 2; t1 = C >> 4; t0 = (((C >> 3) & 1) << 1) | ((C >> 2) & 1 & ~((C >> 3) & 1)); } else if (((C >> 2) & 3) == 3) { t2 = 2; t1 = 2; t0 = C & 3; } else { t2 = C >> 4; t1 = (C >> 2) & 3; t0 = (((C >> 1) & 1) << 1) | (C & 1 & ~((C >> 1) & 1)); }
    if (t0 < 3 && t1 < 3 && t2 < 3 && t3 < 3 && t4 < 3) TRIT[t0 + 3 * (t1 + 3 * (t2 + 3 * (t3 + 3 * t4)))] = T;
  }
  for (int q = 0; q < 48; q++) { int D = q >> 4, a = q & 1, x = (q >> 1) & 7, A = a ? 511 : 0, B = (x << 6) | x, t = D * 22 + B; t ^= A; U48[q] = (A & 0x80) | (t >> 2); }
  for (int v = 0; v < 256; v++) { int b = 0; for (int q = 1; q < 48; q++) { int d = U48[q] - v, e = U48[b] - v; if ((d < 0 ? -d : d) < (e < 0 ? -e : e)) b = q; } Q48[v] = b; }
}

typedef struct { v4 r[4], g[4], b[4], a[4], w[4]; } Block; static float E[6];

static void line(const Block *k, float steps) {
  v4 s = F(0), r = s, g = s, b = s; for (int i = 0; i < 4; i++) { s = ADD(s, k->w[i]); r = ADD(r, MUL(k->r[i], k->w[i])); g = ADD(g, MUL(k->g[i], k->w[i])); b = ADD(b, MUL(k->b[i], k->w[i])); }
  float S = hsum(s), mr = hsum(r) / S, mg = hsum(g) / S, mb = hsum(b) / S; v4 R = F(mr), G = F(mg), B = F(mb), rr = F(0), rg = rr, rb = rr, gg = rr, gb = rr, bb = rr;
  for (int i = 0; i < 4; i++) { v4 x = SUB(k->r[i], R), y = SUB(k->g[i], G), z = SUB(k->b[i], B), wx = MUL(x, k->w[i]), wy = MUL(y, k->w[i]), wz = MUL(z, k->w[i]); rr = ADD(rr, MUL(wx, x)); rg = ADD(rg, MUL(wx, y)); rb = ADD(rb, MUL(wx, z)); gg = ADD(gg, MUL(wy, y)); gb = ADD(gb, MUL(wy, z)); bb = ADD(bb, MUL(wz, z)); }
  float a = hsum(rr), c = hsum(rg), d = hsum(rb), e = hsum(gg), f = hsum(gb), h = hsum(bb), x, y, z; if (a + e + h < 0.3f * S) { E[0] = E[3] = mr; E[1] = E[4] = mg; E[2] = E[5] = mb; return; }
  if (a >= e && a >= h) { x = a; y = c; z = d; } else if (e >= h) { x = c; y = e; z = f; } else { x = d; y = f; z = h; }
  for (int n = 0; n < 3; n++) { float m = ab(x); if (ab(y) > m) m = ab(y); if (ab(z) > m) m = ab(z); if (m < 1e-9f) m = 1e-9f; m = 1 / m; float p = x * m, q = y * m, t = z * m; x = a * p + c * q + d * t; y = c * p + e * q + f * t; z = d * p + f * q + h * t; }
  float l = sq(x * x + y * y + z * z); l = l > 0 ? 1 / l : 1; x *= l; y *= l; z *= l; v4 X = F(x), Y = F(y), Z = F(z), t[4], lo = F(1e9f), hi = F(-1e9f);
  for (int i = 0; i < 4; i++) { t[i] = ADD(ADD(MUL(SUB(k->r[i], R), X), MUL(SUB(k->g[i], G), Y)), MUL(SUB(k->b[i], B), Z)); lo = wasm_f32x4_pmin(lo, t[i]); hi = wasm_f32x4_pmax(hi, t[i]); }
  float L = 1e9f, H = -1e9f, q4[4]; wasm_v128_store(q4, lo); for (int i = 0; i < 4; i++) if (q4[i] < L) L = q4[i]; wasm_v128_store(q4, hi); for (int i = 0; i < 4; i++) if (q4[i] > H) H = q4[i];
  float span = H - L < 1e-6f ? 1e-6f : H - L; v4 inv = F(steps / span), lo4 = F(L), one = F(1), st = F(steps), k1 = F(1 / steps), z0 = F(0), aa = z0, bb2 = z0, cc = z0, r0 = z0, g0 = z0, b0 = z0, r1 = z0, g1 = z0, b1 = z0;
  for (int i = 0; i < 4; i++) { v4 q = wasm_f32x4_nearest(MUL(SUB(t[i], lo4), inv)); q = wasm_f32x4_pmax(z0, wasm_f32x4_pmin(st, q)); v4 T = MUL(q, k1), U = SUB(one, T), wu = MUL(k->w[i], U), wt = MUL(k->w[i], T); aa = ADD(aa, MUL(wu, U)); bb2 = ADD(bb2, MUL(wu, T)); cc = ADD(cc, MUL(wt, T)); r0 = ADD(r0, MUL(wu, k->r[i])); g0 = ADD(g0, MUL(wu, k->g[i])); b0 = ADD(b0, MUL(wu, k->b[i])); r1 = ADD(r1, MUL(wt, k->r[i])); g1 = ADD(g1, MUL(wt, k->g[i])); b1 = ADD(b1, MUL(wt, k->b[i])); }
  float A = hsum(aa), B2 = hsum(bb2), C = hsum(cc), det = A * C - B2 * B2;
  if (det > 1e-3f) { float D = 1 / det, R0 = hsum(r0), G0 = hsum(g0), Bb = hsum(b0), R1 = hsum(r1), G1 = hsum(g1), B1 = hsum(b1); E[0] = (R0 * C - R1 * B2) * D; E[1] = (G0 * C - G1 * B2) * D; E[2] = (Bb * C - B1 * B2) * D; E[3] = (R1 * A - R0 * B2) * D; E[4] = (G1 * A - G0 * B2) * D; E[5] = (B1 * A - Bb * B2) * D; }
  else { E[0] = mr + x * L; E[1] = mg + y * L; E[2] = mb + z * L; E[3] = mr + x * H; E[4] = mg + y * H; E[5] = mb + z * H; }
}
static inline void steps_(const Block *k, float r0, float g0, float b0, float r1, float g1, float b1, float n, int *w) {
  float x = r1 - r0, y = g1 - g0, z = b1 - b0, d = x * x + y * y + z * z, q = d > 0 ? n / d : 0; v4 X = F(x * q), Y = F(y * q), Z = F(z * q), o = F(0.5f - (r0 * x + g0 * y + b0 * z) * q), N = F(n), O = F(0);
  for (int i = 0; i < 4; i++) wasm_v128_store(w + 4 * i, wasm_i32x4_trunc_sat_f32x4(wasm_f32x4_pmax(O, wasm_f32x4_pmin(N, ADD(ADD(ADD(MUL(k->r[i], X), MUL(k->g[i], Y)), MUL(k->b[i], Z)), o)))));
}
static const u8 R2[4] = { 0, 2, 1, 3 }, R3[8] = { 0, 4, 2, 6, 1, 5, 3, 7 };
static inline void flat(u64 *o, u32 r, u32 g, u32 b, u32 a) { o[0] = 0xfffffffffffffdfcull; o[1] = (u64)(r * 257) | ((u64)(g * 257) << 16) | ((u64)(b * 257) << 32) | ((u64)(a * 257) << 48); }
static inline u64 dual(const int *a, const int *b) { u64 h = 0; for (int i = 0; i < 16; i++) h |= ((u64)R2[a[i]] << (62 - 4 * i)) | ((u64)R2[b[i]] << (60 - 4 * i)); return h; }

static void rgb(Block *k, u64 *o) {
  for (int i = 0; i < 4; i++) k->w[i] = F(1); line(k, 7); u32 r0 = byte_(E[0]), g0 = byte_(E[1]), b0 = byte_(E[2]), r1 = byte_(E[3]), g1 = byte_(E[4]), b1 = byte_(E[5]), t; if (r0 == r1 && g0 == g1 && b0 == b1) { flat(o, r0, g0, b0, 255); return; }
  if (r1 + g1 + b1 < r0 + g0 + b0) { t = r0; r0 = r1; r1 = t; t = g0; g0 = g1; g1 = t; t = b0; b0 = b1; b1 = t; }
  int w[16]; steps_(k, r0, g0, b0, r1, g1, b1, 7, w); u64 h = 0; for (int i = 0; i < 16; i++) h |= (u64)R3[w[i]] << (61 - 3 * i);
  o[0] = 0x53ull | (8ull << 13) | ((u64)r0 << 17) | ((u64)r1 << 25) | ((u64)g0 << 33) | ((u64)g1 << 41) | ((u64)b0 << 49) | ((u64)b1 << 57); o[1] = h | (b1 >> 7);
}
static inline void range(const v4 *v, float *lo, float *hi) { v4 a = wasm_f32x4_pmin(wasm_f32x4_pmin(v[0], v[1]), wasm_f32x4_pmin(v[2], v[3])), b = wasm_f32x4_pmax(wasm_f32x4_pmax(v[0], v[1]), wasm_f32x4_pmax(v[2], v[3])); float q[4]; wasm_v128_store(q, a); *lo = q[0]; for (int i = 1; i < 4; i++) if (q[i] < *lo) *lo = q[i]; wasm_v128_store(q, b); *hi = q[0]; for (int i = 1; i < 4; i++) if (q[i] > *hi) *hi = q[i]; }
static inline void four(const v4 *v, float lo, float hi, int *w) { v4 k = F(hi > lo ? 3 / (hi - lo) : 0), L = F(lo), h = F(0.5f), O = F(0), N = F(3); for (int i = 0; i < 4; i++) wasm_v128_store(w + 4 * i, wasm_i32x4_trunc_sat_f32x4(wasm_f32x4_pmax(O, wasm_f32x4_pmin(N, ADD(MUL(SUB(v[i], L), k), h))))); }
static void rgba(Block *k, u64 *o, int see) {
  float lo, hi; range(k->a, &lo, &hi); if (lo == 255) { rgb(k, o); return; }
  if (hi < 2 && see) { v4 r = ADD(ADD(k->r[0], k->r[1]), ADD(k->r[2], k->r[3])), g = ADD(ADD(k->g[0], k->g[1]), ADD(k->g[2], k->g[3])), b = ADD(ADD(k->b[0], k->b[1]), ADD(k->b[2], k->b[3])); flat(o, hsum(r) / 16, hsum(g) / 16, hsum(b) / 16, 0); return; }
  for (int i = 0; i < 4; i++) k->w[i] = see ? ADD(k->a[i], F(8)) : F(8); line(k, 3); u32 q0 = Q48[byte_(E[0])], q2 = Q48[byte_(E[1])], q4 = Q48[byte_(E[2])], q1 = Q48[byte_(E[3])], q3 = Q48[byte_(E[4])], q5 = Q48[byte_(E[5])], t;
  if (U48[q1] + U48[q3] + U48[q5] < U48[q0] + U48[q2] + U48[q4]) { t = q0; q0 = q1; q1 = t; t = q2; q2 = q3; q3 = t; t = q4; q4 = q5; q5 = t; }
  int w1[16], w2[16]; steps_(k, U48[q0], U48[q2], U48[q4], U48[q1], U48[q3], U48[q5], 3, w1); u32 q6 = Q48[(u32)lo], q7 = Q48[(u32)hi]; four(k->a, U48[q6], U48[q7] > U48[q6] ? U48[q7] : U48[q6] + 1, w2);
  u64 T = TRIT[(q0 >> 4) + 3 * ((q1 >> 4) + 3 * ((q2 >> 4) + 3 * ((q3 >> 4) + 3 * (q4 >> 4))))], U = TRIT[(q5 >> 4) + 3 * ((q6 >> 4) + 3 * (q7 >> 4))];
  o[0] = 0x442ull | (12ull << 13) | ((u64)(q0 & 15) << 17) | ((T & 3) << 21) | ((u64)(q1 & 15) << 23) | (((T >> 2) & 3) << 27) | ((u64)(q2 & 15) << 29) | (((T >> 4) & 1) << 33) | ((u64)(q3 & 15) << 34) | (((T >> 5) & 3) << 38) | ((u64)(q4 & 15) << 40) | ((T >> 7) << 44)
    | ((u64)(q5 & 15) << 45) | ((U & 3) << 49) | ((u64)(q6 & 15) << 51) | (((U >> 2) & 3) << 55) | ((u64)(q7 & 15) << 57) | (((U >> 4) & 1) << 61) | (3ull << 62); o[1] = dual(w1, w2);
}
static void la(Block *k, u64 *o) { float a, b, c, d; int w1[16], w2[16]; range(k->r, &a, &b); range(k->a, &c, &d); four(k->r, a, b, w1); four(k->a, c, d, w2); o[0] = 0x442ull | (4ull << 13) | ((u64)a << 17) | ((u64)b << 25) | ((u64)c << 33) | ((u64)d << 41) | (3ull << 62); o[1] = dual(w1, w2); }

EXPORT("encode") void encode(const u8 *px, int w, int h, int kind, u64 *o) {
  int n = kind == 3 ? 2 : 4; Block k; const v4 m = wasm_i32x4_splat(255);
  for (int y = 0; y < h; y += 4) for (int x = 0; x < w; x += 4, o += 2) {
    for (int j = 0; j < 4; j++) {
      const u8 *row = px + (long)((y + j < h ? y + j : h - 1) * w) * n; v4 p;
      if (n == 2) { u8 t[8]; for (int i = 0; i < 4; i++) { const u8 *q = row + (x + i < w ? x + i : w - 1) * 2; t[i] = q[0]; t[4 + i] = q[1]; } v4 u = wasm_u16x8_load8x8(t); k.r[j] = wasm_f32x4_convert_i32x4(wasm_u32x4_extend_low_u16x8(u)); k.a[j] = wasm_f32x4_convert_i32x4(wasm_u32x4_extend_high_u16x8(u)); continue; }
      if (x + 4 <= w) p = wasm_v128_load(row + x * 4); else { u32 t[4]; for (int i = 0; i < 4; i++) t[i] = *(const u32 *)(row + (x + i < w ? x + i : w - 1) * 4); p = wasm_v128_load(t); }
      k.r[j] = wasm_f32x4_convert_i32x4(wasm_v128_and(p, m)); k.g[j] = wasm_f32x4_convert_i32x4(wasm_v128_and(wasm_u32x4_shr(p, 8), m)); k.b[j] = wasm_f32x4_convert_i32x4(wasm_v128_and(wasm_u32x4_shr(p, 16), m)); k.a[j] = wasm_f32x4_convert_i32x4(wasm_u32x4_shr(p, 24));
    }
    if (kind == 0) rgb(&k, o); else if (kind == 3) la(&k, o); else rgba(&k, o, kind == 1);
  }
}
EXPORT("halve") void halve(const u8 *px, int w, int h, int srgb, int n, u8 *q) {
  int W = w > 1 ? w >> 1 : 1, H = h > 1 ? h >> 1 : 1, dx = w > 1 ? n : 0, dy = h > 1 ? w * n : 0;
  for (int y = 0; y < H; y++) { const u8 *p = px + (long)(y * 2 * w) * n; int x = 0;
    if (srgb) { for (; x < W; x++, p += 2 * n, q += n) { const u8 *a = p + dx, *b = p + dy, *c = b + dx; for (int k = 0; k < 3; k++) { u32 s = LIN[p[k]] + LIN[a[k]] + LIN[b[k]] + LIN[c[k]]; q[k] = s < 1024 ? SHADOW[s] : GAM[(s + 8) >> 4]; } q[3] = (p[3] + a[3] + b[3] + c[3] + 2) >> 2; } }
    else for (; x < W; x++, p += 2 * n, q += n) for (int k = 0; k < n; k++) q[k] = (p[k] + p[dx + k] + p[dy + k] + p[dy + dx + k] + 2) >> 2;
  }
}
