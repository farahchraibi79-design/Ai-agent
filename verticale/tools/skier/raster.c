// Tiny z-buffer renderer for modelling previews: triangles with vertex normals and colours -> depth, normal, colour buffers.
#include <math.h>
void raster(const double *p, const double *n, const double *c, const int *t, int nt, int w, int h, float *zb, float *nb, float *cb) {
  // p: screen x, y, 1/depth ; attributes interpolated perspective-correct
  for (int i = 0; i < nt; i++) {
    const double *a = p + 3 * t[3 * i], *b = p + 3 * t[3 * i + 1], *d = p + 3 * t[3 * i + 2]; if (a[2] <= 0 || b[2] <= 0 || d[2] <= 0) continue;
    double ar = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]); if (fabs(ar) < 1e-9) continue;
    int x0 = fmax(0, floor(fmin(a[0], fmin(b[0], d[0])))), x1 = fmin(w - 1, ceil(fmax(a[0], fmax(b[0], d[0])))), y0 = fmax(0, floor(fmin(a[1], fmin(b[1], d[1])))), y1 = fmin(h - 1, ceil(fmax(a[1], fmax(b[1], d[1]))));
    for (int y = y0; y <= y1; y++) for (int x = x0; x <= x1; x++) {
      double px = x + .5, py = y + .5, u = ((b[0] - px) * (d[1] - py) - (b[1] - py) * (d[0] - px)) / ar, v = ((d[0] - px) * (a[1] - py) - (d[1] - py) * (a[0] - px)) / ar, s = 1 - u - v; if (u < 0 || v < 0 || s < 0) continue;
      double z = u * a[2] + v * b[2] + s * d[2]; int k = y * w + x; if (z <= zb[k]) continue; zb[k] = z;
      if (nb) for (int j = 0; j < 3; j++) { double A = u * a[2] / z, B = v * b[2] / z, C = s * d[2] / z; nb[3 * k + j] = A * n[3 * t[3 * i] + j] + B * n[3 * t[3 * i + 1] + j] + C * n[3 * t[3 * i + 2] + j]; cb[3 * k + j] = A * c[3 * t[3 * i] + j] + B * c[3 * t[3 * i + 1] + j] + C * c[3 * t[3 * i + 2] + j]; }
    }
  }
}
