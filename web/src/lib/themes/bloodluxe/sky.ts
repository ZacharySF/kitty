/**
 * The marbled sky, flowing: one WebGL pass over the window at half its size. Each pixel of the sky is fetched a little way
 * along a flow without sources or sinks (the curl of smooth noise) that turns once in 40 s, about 6 px on average and 26 px
 * at most. Orb, dragon, horse, mountains and letters are masked out: there the still cover underneath shows.
 */
const TURN = 40_000, FRAME = 33;
/** The field as it is when nothing moves. */
const REST = 0.9;

const VERTEX = "attribute vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }";
// `spot` is a place on the cover in the pixels of its 1536-wide size, which every length here is given in.
const FRAGMENT = `precision highp float;
uniform sampler2D cover, sky; uniform float turn; uniform vec3 view;
float hash(vec2 p, float seed) { vec3 q = fract(vec3(p.xyx) * .1031 + seed); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z) * 2. - 1.; }
float noise(vec2 p, float seed) { vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(mix(hash(i, seed), hash(i + vec2(1, 0), seed), f.x), mix(hash(i + vec2(0, 1), seed), hash(i + vec2(1, 1), seed), f.x), f.y); }
float psi(vec2 p) { p /= 138.; return cos(turn) * noise(p, 1.7) + sin(turn) * noise(p + 31.4, 5.3); }
void main() {
  vec2 spot = vec2(gl_FragCoord.x, view.y - gl_FragCoord.y) * view.z + vec2(view.x, 0);
  float there = spot.y < 830. ? texture2D(sky, spot / vec2(1536., 830.)).a : 0.;
  if (there < .004) { gl_FragColor = vec4(0); return; }
  vec2 flow = vec2(psi(spot + vec2(0, 1)) - psi(spot - vec2(0, 1)), psi(spot - vec2(1, 0)) - psi(spot + vec2(1, 0))) * 380.;
  gl_FragColor = vec4(texture2D(cover, (spot + flow * there) / 1536.).rgb, 1.) * smoothstep(0., .12, there);
}`;

export type Sky = {
  /** The window's size and the cover's side in it, in CSS pixels. */
  resize(width: number, height: number, side: number): void;
  play(on: boolean): void;
  end(): void;
};

/** null where there is no WebGL: the cover stands still then. */
export function flowing(sheet: HTMLCanvasElement, cover: TexImageSource, sky: TexImageSource): Sky | null {
  const gl = sheet.getContext("webgl", { premultipliedAlpha: true, antialias: false, depth: false, powerPreference: "low-power" });
  const program = gl?.createProgram();
  if (!gl || !program) return null;
  for (const [kind, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(kind)!;
    gl.shaderSource(shader, text);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.bindAttribLocation(program, 0, "p");
  gl.vertexAttribPointer(gl.getAttribLocation(program, "p"), 2, gl.FLOAT, false, 0, 0);
  [cover, sky].forEach((picture, unit) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
    for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]])
      gl.texParameteri(gl.TEXTURE_2D, name, value);
  });
  gl.uniform1i(gl.getUniformLocation(program, "cover"), 0);
  gl.uniform1i(gl.getUniformLocation(program, "sky"), 1);
  const turn = gl.getUniformLocation(program, "turn"), view = gl.getUniformLocation(program, "view");
  let frame = 0, last = 0, turned = 0;
  const draw = () => {
    gl.uniform1f(turn, (turned / TURN) * 2 * Math.PI + REST);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  const run = (time: number) => {
    frame = requestAnimationFrame(run);
    if (time - last < FRAME) return;
    // It goes on from where it stood, however long it stood there.
    turned += last ? Math.min(100, time - last) : 0;
    last = time;
    draw();
  };
  return {
    resize(width, height, side) {
      sheet.width = Math.ceil(width / 2);
      sheet.height = Math.ceil(height / 2);
      gl.viewport(0, 0, sheet.width, sheet.height);
      const scale = 1536 / side;
      gl.uniform3f(view, ((side - width) / 2) * scale, sheet.height, 2 * scale);
      draw();
    },
    play(on) {
      cancelAnimationFrame(frame);
      last = 0;
      if (on) frame = requestAnimationFrame(run);
    },
    end() {
      cancelAnimationFrame(frame);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
