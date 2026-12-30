/** The grading table as a texture. The maths live in gradetable.js, which also runs in the loading worker. */
import * as THREE from 'three';
import { LUT_SIZE, gradeTable } from './gradetable.js';
export { LUT_SIZE, curve, gradePixel } from './gradetable.js';

/** data: result of gradeTable(), computed here when it is missing. */
export function buildLut(grade, data = gradeTable(grade)) {
  const N = LUT_SIZE, t = new THREE.Data3DTexture(data, N, N, N); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}
