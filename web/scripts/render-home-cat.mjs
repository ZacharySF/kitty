// Renders Rika's cat to the two sheets the app plays from: a body modelled in the round, lit from above and set in dots of one
// size. On Home (src/lib/home/cat.webp, drawn by Cat.svelte) a cell is lit (white), hers but dark (black), or not hers (clear);
// the app colours them. While a focus runs (focus.webp, drawn by Focus.svelte) she has twice the dots each way and her own
// colours, and the last tile says when each of her dots comes. Drawn here and not in the app, which so needs no WebGL.
// Run from web/ with Node >=22 and a Playwright Chromium and ffmpeg: node scripts/render-home-cat.mjs
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { BREATHS, COLUMNS, FRAMES, H, STEPS, W } from "../src/lib/home/catSheet.ts";
import { SHARES, TIMES } from "../src/lib/home/focusFace.ts";

const FRAGMENT = `#version 300 es
precision highp float;
uniform float wake, breath, gain, lids, sc;
uniform bool shares;
uniform vec3 ink;
out vec4 set;
mat3 head; vec3 at; const float BIG = 1.24;
float ball(vec3 p, vec3 r) { float k = length(p / r); return k * (k - 1.0) / max(length(p / (r * r)), 1e-4); }
float rod(vec3 p, vec3 a, vec3 b, float r, float q) { vec3 d = b - a; float h = clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0); return length(p - a - d * h) - mix(r, q, h); }
float join(float a, float b, float k) { float h = max(k - abs(a - b), 0.0) / k; return min(a, b) - h * h * k * 0.25; }
float bend(vec3 p, vec3 A, vec3 B, vec3 C, float r, float q) {
  float d = 9.0; vec3 last = A;
  for (int i = 1; i <= 7; i++) { float t = float(i) / 7.0; vec3 n = mix(mix(A, B, t), mix(B, C, t), t); d = min(d, rod(p, last, n, mix(r, q, t - 1.0 / 7.0), mix(r, q, t))); last = n; }
  return d;
}
float ear(vec3 p, float side) {
  p.x *= side; p -= vec3(0.150, 0.165, -0.02);
  float a = 0.30; p.xy = mat2(cos(a), sin(a), -sin(a), cos(a)) * p.xy;
  float w = 0.105 * (1.0 - clamp(p.y / 0.235, 0.0, 1.0));
  return max(length(vec2(p.x, p.z * 1.8)) - w, max(p.y - 0.22, -p.y - 0.10)) * 0.62 - 0.010;
}
float skull(vec3 p) {
  float d = ball(p - vec3(0, 0.02, -0.02), vec3(0.262, 0.236, 0.262));
  float s = abs(p.x);
  d = join(d, ball(vec3(s, p.yz) - vec3(0.125, -0.075, 0.085), vec3(0.125, 0.115, 0.125)), 0.08);
  d = join(d, ball(p - vec3(0.0, -0.055, 0.215), vec3(0.070, 0.062, 0.115)), 0.07);
  d = join(d, ball(vec3(s, p.yz) - vec3(0.042, -0.098, 0.268), vec3(0.062, 0.048, 0.062)), 0.03);
  d = join(d, ball(p - vec3(0.0, -0.150, 0.215), vec3(0.060, 0.040, 0.070)), 0.04);
  return join(d, min(ear(p, 1.0), ear(p, -1.0)), 0.05);
}
float map(vec3 p) {
  float up = breath * 0.028;
  float d = ball(p - vec3(0.36, 0.45, -0.08), vec3(0.78, 0.455 + up, 0.42 + up * 0.6));
  // shoulder, then the haunch with the thigh folded under it
  d = join(d, ball(p - vec3(-0.27, 0.37, 0.05), vec3(0.36, 0.39, 0.37)), 0.14);
  d = join(d, ball(p - vec3(0.86, 0.38, 0.06), vec3(0.42, 0.44 + up * 0.4, 0.42)), 0.14);
  d = join(d, ball(p - vec3(0.76, 0.27, 0.30), vec3(0.37, 0.27, 0.22)), 0.05);
  d = join(d, ball(p - vec3(-0.26, 0.30, 0.30), vec3(0.20, 0.27, 0.17)), 0.07);
  d = join(d, rod(p, vec3(-0.34, 0.38 + 0.10 * wake, 0.04), at + vec3(0.08, -0.05, -0.10), 0.29, 0.215), 0.18);
  d = join(d, rod(p, vec3(-0.26, 0.12, 0.40), vec3(-0.82, 0.085, 0.62), 0.105, 0.085), 0.06);
  d = join(d, rod(p, vec3(-0.40, 0.12, 0.20), vec3(-0.98, 0.085, 0.36), 0.105, 0.085), 0.05);
  d = join(d, rod(p, vec3(0.62, 0.08, 0.48), vec3(0.36, 0.07, 0.53), 0.085, 0.075), 0.05);
  d = join(d, bend(p, vec3(1.20, 0.17, 0.05), vec3(1.42, 0.02, 0.86), vec3(0.30, 0.065, 0.70), 0.085, 0.060), 0.03);
  return join(d, skull(head * (p - at) / BIG) * BIG, 0.09);
}
mat3 turn(vec3 a) {
  vec3 c = cos(a), s = sin(a);
  return mat3(c.z, s.z, 0, -s.z, c.z, 0, 0, 0, 1) * mat3(1, 0, 0, 0, c.x, s.x, 0, -s.x, c.x) * mat3(c.y, 0, -s.y, 0, 1, 0, s.y, 0, c.y);
}
float bayer(ivec2 c) { int v = 0; for (int i = 0; i < 3; i++) { int x = (c.x >> i) & 1, y = (c.y >> i) & 1; v = v * 4 + (x ^ y) * 2 + y; } return (float(v) + 0.5) / 64.0; }
void main() {
  vec2 cell = gl_FragCoord.xy / sc;
  vec2 uv = vec2((cell.x - 73.0) / 63.0, (cell.y - 7.0) / 63.0);
  at = mix(vec3(-0.70, 0.36, 0.50), vec3(-0.62, 0.93, 0.24), wake);
  head = transpose(turn(mix(vec3(-0.36, -0.30, 0.05), vec3(-0.27, -0.28, 0.0), wake)));
  // from the front, a little from above
  float t = 0.17; vec3 f = vec3(0, -sin(t), -cos(t)), u = vec3(0, cos(t), -sin(t));
  vec3 o = vec3(uv.x, 0.0, 0.0) + u * (uv.y - 0.10) - f * 3.0;
  float s = 0.6, d = 1.0;
  for (int i = 0; i < 80; i++) { d = map(o + f * s); if (d < 0.002 || s > 5.0) break; s += d * 0.85; }
  set = vec4(0);
  if (d > 0.012) return;
  set = vec4(0, 0, 0, 1);
  vec3 p = o + f * s; vec2 e = vec2(0.006, 0);
  vec3 n = normalize(vec3(map(p + e.xyy) - map(p - e.xyy), map(p + e.yxy) - map(p - e.yxy), map(p + e.yyx) - map(p - e.yyx)));
  // one soft light from above, a little to the front
  vec3 key = normalize(vec3(-0.22, 0.90, 0.52));
  float lit = clamp(dot(n, key) * 0.62 + 0.38, 0.0, 1.0), shade = 1.0, m = 0.06;
  for (int i = 0; i < 14; i++) { float h = map(p + n * 0.02 + key * m); shade = min(shade, 3.5 * h / m); m += max(h, 0.05); if (shade < 0.0 || m > 1.5) break; }
  float open = 1.0; for (int i = 1; i < 6; i++) { float h = 0.05 * float(i); open -= (h - map(p + n * h)) * 1.5 / float(i); }
  float v = 0.95 * pow(lit, 3.1) * mix(0.62, 1.0, clamp(shade, 0.0, 1.0)) * clamp(open, 0.10, 1.0);
  v = 0.03 + v + 0.13 * pow(1.0 - max(dot(n, -f), 0.0), 3.0);
  vec3 h = head * (p - at) / BIG;
  float own = smoothstep(0.44, 0.34, length(h));
  v = mix(v, v * 1.15 + 0.16, own * (1.0 - wake));
  // what lies behind her head stays in its shade
  float paw = smoothstep(0.22, 0.17, p.y);
  if (own == 0.0) v *= mix(mix(0.30, 1.0, smoothstep(0.0, 0.20, skull(h) * BIG)), 1.0, paw);
  if (p.x < -0.30) v += paw * (1.0 - wake) * 0.75 * smoothstep(0.1, 0.9, n.y);
  v += own * smoothstep(1.0, 0.6, length((h.xy - vec2(0.0, -0.095)) / vec2(0.115, 0.085))) * step(0.1, h.z) * 0.24;
  v += own * wake * 0.16 * (1.0 - v);
  // the ears are hollow
  vec2 q = vec2(abs(h.x) - 0.150 - (h.y - 0.165) * 0.31, h.y - 0.165);
  if (h.z > -0.02 && own > 0.0 && q.y > 0.055 && abs(q.x) < 0.062 * (1.0 - q.y / 0.17)) v *= 0.25;
  #define PLACE(P) floor(vec2((at + transpose(head) * (P) * BIG).x, dot(at + transpose(head) * (P) * BIG, u) + 0.10) * 63.0 + vec2(73.0, 7.0))
  vec2 dot_ = floor(gl_FragCoord.xy), nose = PLACE(vec3(0.0, -0.055, 0.33)) * sc, r = floor((dot_ - nose) / sc + 0.5);
  if (abs(r.x) <= 3.0 && abs(r.y) <= 2.0) v = max(v, 0.9 / gain);
  if ((r.y == 0.0 && abs(r.x) <= 1.0) || (r.x == 0.0 && r.y > -3.0 && r.y < 0.0) || (r.y == -3.0 && abs(r.x) >= 1.0 && abs(r.x) <= 2.0)) v = 0.0;
  // her eyes: one size, one line, set dot by dot
  float lid = smoothstep(0.35, 0.9, wake) * lids, row = PLACE(vec3(0.0, 0.025, 0.24)).y;
  for (float side = -1.0; side < 2.0; side += 2.0) {
    r = floor((dot_ - vec2(PLACE(vec3(side * 0.136, 0.030, 0.200)).x, row) * sc) / sc + 0.5); vec2 a = abs(r);
    if (lid < 0.25) {
      if (a.x * 0.6 + a.y <= 3.6) v = max(v, 1.12);
      if ((r.y == -1.0 && a.x <= 1.0) || (r.y == 0.0 && (a.x == 2.0 || a.x == 3.0))) v = 0.0;
    } else {
      float tall = floor(2.0 * lid + 0.5);
      if (a.x <= 3.0 && a.y <= tall + 1.0 && a.x + a.y < 5.0) v = max(v, 0.97);
      if (a.x <= 2.0 && a.y <= tall && a.x + a.y < 4.0) v = 0.0;
      if (lid > 0.7 && r == vec2(-1.0, 1.0)) v = 2.0;
    }
  }
  float need = bayer(ivec2(dot_)) * 0.97 + 0.015;
  if (v * gain <= need) return;
  // the bright ones come first, as a print does in the developer
  if (shares) set.rgb = vec3(clamp(need / (v * gain) + fract(sin(dot(dot_, vec2(12.9898, 78.233))) * 43758.5453) * 0.08 - 0.04, 0.004, 0.992));
  else set.rgb = ink;
}`;

/** [wake, breath, lids] of every frame, in the order catSheet.ts names them. */
const breaths = Array.from({ length: BREATHS }, (_, i) => Math.sin((i / (BREATHS - 1) - 0.5) * Math.PI));
const frames = [
  ...breaths.map((breath) => [0, breath, 1]),
  ...breaths.map((breath) => [1, breath, 1]),
  ...Array.from({ length: STEPS + 1 }, (_, i) => [(i / STEPS) ** 2 * (3 - (2 * i) / STEPS), 0, 1]),
  [1, 0, 0.6],
  [1, 0, 0],
];
if (frames.length !== FRAMES) throw new Error(`${frames.length} frames`);

const INK = [0.961, 0.961, 0.969];
/** Asleep she is drawn there dot by dot, so none of her breaths are in it. */
const SHEETS = [
  { file: "cat.webp", times: 1, ink: [1, 1, 1], frames },
  { file: "focus.webp", times: TIMES, ink: INK, frames: [...frames.slice(BREATHS), [0, 0, 1, true]] },
];
if (SHEETS[1].frames.length !== SHARES + 1) throw new Error(`${SHEETS[1].frames.length} frames for a focus`);

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, args: ["--enable-unsafe-swiftshader"] });
const page = await browser.newPage();
for (const { file, times, ink, frames } of SHEETS) {
  const sheet = await page.evaluate(async ([fragment, frames, W, H, columns, times, ink]) => {
    const canvas = Object.assign(document.createElement("canvas"), { width: W, height: H });
    const gl = canvas.getContext("webgl2", { antialias: false, preserveDrawingBuffer: true }), program = gl.createProgram();
    for (const [type, text] of [[gl.VERTEX_SHADER, "#version 300 es\nvoid main(){vec2 p=vec2(gl_VertexID&1,gl_VertexID>>1)*4.-1.;gl_Position=vec4(p,0,1);}"], [gl.FRAGMENT_SHADER, fragment]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, text);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    gl.useProgram(program);
    const at = (name) => gl.getUniformLocation(program, name), [wake, breath, gain, lids, shares] = ["wake", "breath", "gain", "lids", "shares"].map(at);
    gl.uniform1f(at("sc"), times);
    gl.uniform3f(at("ink"), ...ink);
    const all = Object.assign(document.createElement("canvas"), { width: W * columns, height: H * Math.ceil(frames.length / columns) }), pen = all.getContext("2d");
    frames.forEach(([up, chest, open, when = false], i) => {
      gl.uniform1f(wake, up);
      gl.uniform1f(breath, chest);
      gl.uniform1f(gain, 0.7 + 0.3 * up);
      gl.uniform1f(lids, open);
      gl.uniform1i(shares, when);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      pen.drawImage(canvas, (i % columns) * W, Math.floor(i / columns) * H);
    });
    return all.toDataURL("image/png").split(",")[1];
  }, [FRAGMENT, frames, W * times, H * times, COLUMNS, times, ink]);
  // The browser's own WebP is lossless too, but three times as large.
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-i", "pipe:0", "-c:v", "libwebp", "-pix_fmt", "bgra", "-lossless", "1", "-compression_level", "6", "-quality", "100",
    fileURLToPath(new URL(`../src/lib/home/${file}`, import.meta.url))], { input: Buffer.from(sheet, "base64") });
}
await browser.close();
