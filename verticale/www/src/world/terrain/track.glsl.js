/** GLSL of the ski tracks: reading them in the terrain material (TRACK_PARS) and stamping them in the track maps (STAMP). */
import * as THREE from 'three';

/** One set per terrain; Tracks fills it. uTrack* = window centre x, z, 1 / window size, texel size (m). */
export const trackUniforms = () => ({ tTrack0: { value: null }, tTrack1: { value: null }, uTrack0: { value: new THREE.Vector4(1e7, 1e7, 1, 1) }, uTrack1: { value: new THREE.Vector4(1e7, 1e7, 1, 1) } });

// Both maps wrap around: a point of the world always lives at the same texel, the window just slides over it.
// r = height of the surface above untouched snow (m), g = -1 planed smooth .. +1 loose crumbs.
export const TRACK_VERTEX = /* glsl */`
uniform highp sampler2D tTrack0; uniform highp vec4 uTrack0;
float trackRelief( vec2 p, float cell ) {
  vec2 d = abs( p - uTrack0.xy ) * uTrack0.z; float w = 1.0 - smoothstep( 0.40, 0.47, max( d.x, d.y ) );
  return w > 0.0 ? w * textureLod( tTrack0, p * uTrack0.z, max( 0.0, log2( cell / uTrack0.w ) - 0.5 ) ).r : 0.0;
}`;
export const TRACK_PARS = /* glsl */`
uniform highp sampler2D tTrack0, tTrack1; uniform highp vec4 uTrack0, uTrack1;
float trackPolish = 0.0, trackShade = 1.0;
vec2 trackAt( highp vec2 p ) { return textureLod( tTrack0, p * uTrack0.z, 0.0 ).rg; }
/** Returns slope x, z, height (m), looseness; trackShade = sun reaching the bottom of the groove. */
vec4 trackSurface( highp vec2 p, vec2 dx, vec2 dy, float dist ) {
  vec2 a = abs( p - uTrack0.xy ) * uTrack0.z, b = abs( p - uTrack1.xy ) * uTrack1.z; float w0 = 1.0 - smoothstep( 0.40, 0.47, max( a.x, a.y ) ), w1 = ( 1.0 - smoothstep( 0.42, 0.49, max( b.x, b.y ) ) ) * ( 1.0 - w0 );
  vec4 o = vec4( 0.0 ); float loose = 0.0;
  if ( w0 > 0.0 ) {
    vec2 uv = p * uTrack0.z, gx = dx * uTrack0.z, gy = dy * uTrack0.z; float e = uTrack0.w * uTrack0.z; vec2 c = textureGrad( tTrack0, uv, gx, gy ).rg;
    if ( abs( c.r ) + abs( c.g ) > 0.0004 ) {
      
#ifdef LOWQ
      float r = 2.0 * textureGrad( tTrack0, uv + vec2( e, 0.0 ), gx, gy ).r - c.r, l = c.r, d = 2.0 * textureGrad( tTrack0, uv + vec2( 0.0, e ), gx, gy ).r - c.r, u = c.r;
#else
      float l = textureGrad( tTrack0, uv - vec2( e, 0.0 ), gx, gy ).r, r = textureGrad( tTrack0, uv + vec2( e, 0.0 ), gx, gy ).r, u = textureGrad( tTrack0, uv - vec2( 0.0, e ), gx, gy ).r, d = textureGrad( tTrack0, uv + vec2( 0.0, e ), gx, gy ).r;
#endif
      o = vec4( vec2( r - l, d - u ) / ( 2.0 * uTrack0.w ), c.r, abs( c.g ) ) * w0; loose = c.g * w0;
#ifndef LOWQ
      if ( dist < 30.0 && c.r < -0.004 ) { // the lip of the groove shades its bottom
        vec2 s = normalize( uSunDir.xz ); float t = max( 0.06, uSunDir.y / max( 0.05, length( uSunDir.xz ) ) ), k = 0.0;
        for ( int i = 0; i < 4; i ++ ) { float q = 0.035 + 0.05 * float( i * i + i ); k = max( k, ( trackAt( p + s * q ).r - c.r - q * t ) / ( 0.006 + q * 0.12 ) ); }
        trackShade = 1.0 - 0.85 * clamp( k, 0.0, 1.0 ) * w0 * smoothstep( 30.0, 18.0, dist );
      }
#endif
    }
  }
  if ( w1 > 0.0 ) {
    vec2 uv = p * uTrack1.z, gx = dx * uTrack1.z, gy = dy * uTrack1.z; float e = uTrack1.w * uTrack1.z * 0.5; vec2 c = textureGrad( tTrack1, uv, gx, gy ).rg;
    if ( abs( c.r ) + abs( c.g ) > 0.0004 ) {
      
#ifdef LOWQ
      float r = 2.0 * textureGrad( tTrack1, uv + vec2( e, 0.0 ), gx, gy ).r - c.r, l = c.r, d = 2.0 * textureGrad( tTrack1, uv + vec2( 0.0, e ), gx, gy ).r - c.r, u = c.r;
#else
      float l = textureGrad( tTrack1, uv - vec2( e, 0.0 ), gx, gy ).r, r = textureGrad( tTrack1, uv + vec2( e, 0.0 ), gx, gy ).r, u = textureGrad( tTrack1, uv - vec2( 0.0, e ), gx, gy ).r, d = textureGrad( tTrack1, uv + vec2( 0.0, e ), gx, gy ).r;
#endif
      o += vec4( vec2( r - l, d - u ) / uTrack1.w * 1.6, c.r * 1.5, abs( c.g ) ) * w1; loose += c.g * w1;
    }
  }
  trackPolish = max( 0.0, - loose ) * 0.75; float crumbs = max( 0.0, loose );
  if ( crumbs > 0.05 && dist < 40.0 ) { vec4 k = DETAIL( chop, p * 1.7, vec2( 0.6, 0.8 ), 1.0 ), g = DETAIL( grain, p, vec2( 0.8, 0.6 ), 0.45 ); o.xy += ( k.xy * 0.5 + g.xy * 1.1 ) * crumbs * smoothstep( 40.0, 15.0, dist ); }
  return vec4( o.xy, o.z, clamp( o.w, 0.0, 1.0 ) );
}`;

// One instance = one piece of track; four copies of the quad cover the wrap-around. kind: 0 line, 1 round mark, 2 pair of skis, 3 worn band of a race course, -1 erase.
// iKind: side, skid, powder at the start, kind. iTo: the same three at the end, distance along the line at the start (m).
// A line (kind 0) may be see-through: kind + 0.4 = nothing of it at the start, 0.4 in the last number = nothing of it at the end.
export const STAMP_VERTEX = /* glsl */`
attribute vec4 iEnds, iNormals, iShape, iKind, iTo; uniform vec4 uWin; uniform float uCoarse;
varying vec4 vP; varying highp vec2 vW; varying vec4 vS; varying vec4 vK;
void main() {
  float t = position.y, side = position.x, copy = position.z, kind = iKind.w; vec2 a = iEnds.xy, b = iEnds.zw, p, bow = vec2( 0.0 ); float hw = mix( iShape.x, iShape.y, t ), depth = mix( iShape.z, iShape.w, t ), l = distance( a, b );
  float wide = max( hw, uCoarse ); depth *= mix( 1.0, hw / wide, 0.7 ); hw = wide; float reach = hw;
  if ( kind < -0.5 ) { p = mix( a, b, vec2( side * 0.5 + 0.5, t ) ); vP = vec4( 0.0 ); }
  else if ( kind > 0.5 && kind < 1.5 ) { reach = hw * 1.9; vec2 q = vec2( side, t * 2.0 - 1.0 ); p = a + q * reach; vP = vec4( q * reach, 0.0, 0.0 ); }
  else { // the piece follows the arc given by the directions of travel at its two ends
    vec2 u = ( b - a ) / max( l, 1e-4 ), n = vec2( - u.y, u.x ); bow = clamp( - vec2( dot( iNormals.xy, u ), dot( iNormals.zw, u ) ) / max( vec2( dot( iNormals.xy, n ), dot( iNormals.zw, n ) ), 0.3 ), -0.6, 0.6 ) * l;
    reach = hw * 1.25 + ( kind > 1.5 && kind < 2.5 ? 0.17 : 0.0 ) + 0.05 + max( iKind.y, iTo.y ) * 0.16 + max( iKind.z, iTo.z ) * 0.16 + uCoarse + 0.15 * ( abs( bow.x ) + abs( bow.y ) ); p = mix( a, b, t ) + mix( iNormals.xy, iNormals.zw, t ) * side * reach; vP = vec4( side * reach, t, bow );
  }
  vW = p; vS = vec4( hw, depth, reach, kind ); vK = vec4( mix( iKind.xyz, iTo.xyz, t ), kind < 0.5 ? 1.0 - 2.5 * mix( iKind.w, iTo.w, t ) : iTo.w + t * l );
  vec2 m = ( a + b ) * 0.5 / uWin.z, tile = floor( m ), f = m - tile, shift = vec2( f.x < 0.5 ? 1.0 : -1.0, f.y < 0.5 ? 1.0 : -1.0 ) * vec2( mod( copy, 2.0 ), step( 1.5, copy ) );
  gl_Position = vec4( ( p / uWin.z - tile + shift ) * 2.0 - 1.0, 0.0, 1.0 );
}`;
export const STAMP_FRAGMENT = /* glsl */`
varying vec4 vP; varying highp vec2 vW; varying vec4 vS; varying vec4 vK; uniform float uCoarse, uTexel; uniform highp vec4 uClip;
float h1( float n ) { return fract( sin( n * 127.1 ) * 43758.5453 ); }
float n1( float x ) { float i = floor( x ), f = x - i; f = f * f * ( 3.0 - 2.0 * f ); return mix( h1( i ), h1( i + 1.0 ), f ); }
float n2( highp vec2 p ) { highp vec2 i = floor( p ); vec2 f = p - i; i = mod( i, 113.0 ); f = f * f * ( 3.0 - 2.0 * f ); float a = i.x + i.y * 57.0; return mix( mix( h1( a ), h1( a + 1.0 ), f.x ), mix( h1( a + 57.0 ), h1( a + 58.0 ), f.x ), f.y ); }
void main() {
  if ( vW.x < uClip.x || vW.y < uClip.y || vW.x > uClip.z || vW.y > uClip.w ) discard;      // the map wraps around: what lies outside of the strip belongs to another place
  float hw = vS.x, d = vS.y, kind = vS.w, side = vK.x, skid = vK.y, powder = vK.z, h, g, alpha;
  if ( kind < -0.5 ) { gl_FragColor = vec4( 0.0, 0.0, 0.0, 1.0 ); return; }
  if ( kind > 0.5 && kind < 1.5 ) { // landing or fall: bowl with a crumbly rim
    float a = atan( vP.y, vP.x ), r = length( vP.xy ) / hw * ( 1.0 + 0.22 * ( n1( a * 2.2 + 9.0 + side ) - 0.5 ) ), rim = exp( - pow( ( r - 1.12 ) / 0.26, 2.0 ) ), lump = n2( vP.xy * 9.0 + side );
    h = - d * smoothstep( 1.05, 0.35, r ) + d * 0.55 * rim * ( 0.5 + lump ); g = mix( 0.35, 1.0, rim ) ; alpha = smoothstep( 1.85, 1.3, r );
    gl_FragColor = vec4( h, g, 0.0, alpha ); return;
  }
  float t = vP.y, v = vP.x - vP.z * t * ( 1.0 - t ) * ( 1.0 - t ) + vP.w * t * t * ( 1.0 - t ), born = smoothstep( 0.0, 0.003, d ) * ( kind < 0.5 ? vK.w : 1.0 );
  if ( kind > 2.5 ) { // where the whole field has turned: planed to a hard polish, washboard where the skis chattered, loose snow on the outside only
    float x = v / hw, edge = 1.0 - smoothstep( 0.55, 1.0, abs( x ) + 0.30 * ( n2( vW * 0.9 ) - 0.5 ) ), rub = n1( v * 9.0 + 3.0 ) * 0.6 + n1( v * 31.0 ) * 0.4, turn = smoothstep( 0.5, 1.0, skid );
    float buzz = sin( vK.w * 16.0 + 3.0 * n1( v * 3.0 ) + 2.0 * n1( vK.w * 0.7 ) ) * smoothstep( 0.45, 0.8, n2( vW * 0.35 + 9.0 ) ) * turn * smoothstep( 0.02, 0.2, 1.0 - uCoarse * 4.0 );
    float out1 = smoothstep( 0.55, 0.85, x * side ) * ( 1.0 - smoothstep( 0.95, 1.2, x * side ) ) * abs( side ) * turn, loose = out1 * ( 0.3 + 0.9 * n2( vW * 5.0 ) );
    h = - d * edge * ( 0.75 + 0.35 * rub ) + 0.0022 * buzz * edge + 0.020 * loose; g = mix( - 0.95 * ( 0.35 + 0.65 * skid ) * ( 0.75 + 0.25 * rub ), 0.7, clamp( out1 * 1.2, 0.0, 1.0 ) );
    alpha = max( edge * ( 0.45 + 0.5 * skid ), min( 1.0, loose * 1.3 ) ) * ( 1.0 - smoothstep( 0.86, 1.0, abs( vP.x ) / vS.z ) ); gl_FragColor = vec4( h, g, 0.0, alpha ); return;
  }
  if ( kind > 1.5 ) { float q = sign( v ); v = ( abs( v ) - 0.17 ) * q; }
  float x = v / hw, o = x * side, soft = max( 0.2, 0.75 * uTexel / hw ), inside = 1.0 - smoothstep( 1.0 - soft, 1.0 + soft, abs( x ) );      // never sharper than a texel, or thin cuts turn into beads
  float broad = n2( vW * 3.1 ), lumps = mix( 0.5, broad * 0.55 + n2( vW * 13.0 ) * 0.55, 0.25 + 0.75 * max( skid, powder ) );
  // Hard snow, clean carve: a bevelled cut, deepest on the inner edge. Skidding: planed flat with fine scratches.
  float carve = - d * mix( 1.0, 0.45, clamp( o * 0.5 + 0.5, 0.0, 1.0 ) ), planed = - d * 0.75 - d * 0.30 * n1( v * 46.0 ) - d * 0.2 * n1( v * 13.0 + 3.0 );
  float trough = - d * pow( max( 0.0, 1.0 - x * x * 0.8 ), 0.65 ) * ( 0.86 + 0.24 * broad );
  h = mix( mix( carve, planed, skid ), trough, powder ) * inside; g = mix( mix( 0.10, -0.75, skid ), 0.45, powder ) * inside;
  // Snow thrown to the outside of the turn, a lower rim inside.
  float rw = 0.020 + 0.09 * skid + 0.10 * powder + uCoarse * 0.5, ro = ( abs( v ) - hw - rw * 0.8 ) / rw, rim = exp( - ro * ro * 1.6 ) * smoothstep( - soft, soft, abs( x ) - 0.95 ) * mix( 0.30, 1.0, smoothstep( -0.15, 0.15, o ) );
  float pile = mix( d * 0.45, min( d * 1.6, 0.040 ), skid ); pile = mix( pile, d * 0.42, powder );
  h += rim * pile * ( 0.45 + lumps ); g = mix( g, 0.95, rim * ( 0.4 + 0.6 * max( skid, powder ) ) );
  alpha = max( inside, smoothstep( 0.02, 0.3, rim ) ) * ( 1.0 - smoothstep( 0.86, 1.0, abs( vP.x ) / vS.z ) ) * born;
  gl_FragColor = vec4( h, g, 0.0, alpha );
}`;
