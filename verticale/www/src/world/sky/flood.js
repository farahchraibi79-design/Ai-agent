/** Floodlit pistes at night: pools of light, bright under the lamps and two stops darker between them, from masts on both sides, baked into a small map over the near grid (R8, 1 = full flood). Pure function. */
export function bakeFloodMap(json, b, N = 512) {
  const sx = (b.x1 - b.x0) / N, sz = (b.z1 - b.z0) / N, F = new Float32Array(N * N), D = new Uint8Array(N * N), masts = [];
  for (const p of json.pistes ?? []) { let acc = 20, side = 1; for (let i = 1; i < p.points.length; i++) {
    const [ax, az, w] = p.points[i - 1], [bx, bz] = p.points[i], L = Math.hypot(bx - ax, bz - az) || 1, nx = -(bz - az) / L, nz = (bx - ax) / L;
    for (acc += L; acc >= 48; acc -= 48) { const t = 1 - (acc - 48) / L, r = Math.min(w, 60) * 0.5 + 3; masts.push([ax + (bx - ax) * t + nx * r * side, az + (bz - az) * t + nz * r * side, -nx * side, -nz * side, r]); side = -side; } } }
  for (const [x, z, dx, dz, r] of masts) { // pool centred inside the piste, soft edges, some spill
    const cx = x + dx * r * 0.85, cz = z + dz * r * 0.85, R = r * 0.55 + 5, i0 = Math.max(0, Math.floor((cx - R * 2 - b.x0) / sx)), i1 = Math.min(N - 1, Math.ceil((cx + R * 2 - b.x0) / sx)), j0 = Math.max(0, Math.floor((cz - R * 2 - b.z0) / sz)), j1 = Math.min(N - 1, Math.ceil((cz + R * 2 - b.z0) / sz));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const q = Math.hypot(b.x0 + (i + 0.5) * sx - cx, b.z0 + (j + 0.5) * sz - cz) / R; F[j * N + i] += 1.8 * Math.exp(-q * q * 2) + 0.15 / (1 + q * q * 2) * Math.max(0, 1 - q / 2); }
  }
  for (let i = 0; i < D.length; i++) D[i] = 255 * (1 - Math.exp(-F[i] * 1.15));
  return { data: D, size: N, masts, box: [b.x0, b.z0, 1 / (b.x1 - b.x0), 1 / (b.z1 - b.z0)] };
}
