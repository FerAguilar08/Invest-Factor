// Hace girar la Tierra del fondo. Dibuja solo el planeta, justo encima del de la foto fija: el cielo y las estrellas
// son de la foto. Si algo falla, o la persona pidió menos movimiento, simplemente se queda la foto.
// Las fórmulas de luz son las mismas de scripts/make-earth.py; si cambia una, cambia la otra.
const TURN = 180; // segundos por vuelta
const TALL = { ratio: 1170 / 2532, horizon: .235, radius: 1.02 }, WIDE = { ratio: 2400 / 1500, horizon: .34, radius: .78 };

const VERT = 'attribute vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }';
const FRAG = `
precision highp float;
uniform sampler2D lights, land, clouds; uniform vec2 center; uniform float R, radius, height, turn, drift;
const float PI = 3.14159265;
void main() {
  vec2 q = (vec2(gl_FragCoord.x, height - gl_FragCoord.y) - center) / R;
  float X = q.x, Y = -q.y, r = length(q), inside = clamp((1. - r) * R + .5, 0., 1.);
  if (inside <= 0.) { gl_FragColor = vec4(0.); return; }
  float Z = sqrt(max(0., 1. - r * r));
  const float a = .7330383, b = .4712389; // 42° y 27°
  float y1 = Y * cos(a) - Z * sin(a), z1 = Y * sin(a) + Z * cos(a);
  float y2 = y1 * cos(b) + z1 * sin(b), z2 = -y1 * sin(b) + z1 * cos(b);
  vec2 uv = vec2(atan(X, z2) / (2. * PI) + turn, .5 - asin(clamp(y2, -1., 1.)) / PI);
  float city = texture2D(lights, uv, -.7).r, sky = texture2D(clouds, uv + vec2(drift, 0.)).r;
  vec3 c = vec3(.002, .004, .005) + texture2D(land, uv).r * vec3(.026, .035, .035) + sky * vec3(.052, .078, .084);
  vec3 warm = mix(vec3(1., .66, .32), vec3(1., .90, .70), city);
  c += (city * warm * 2.6 + (texture2D(lights, uv, 2.).r * .9 + texture2D(lights, uv, 4.).r * .8) * vec3(1., .74, .44)) * (1. - .5 * sky);
  c *= .25 + .75 * clamp(Z / .45, 0., 1.);
  float d = (r - 1.) * radius, s = (X * radius - .2) / .42, power = .16 + .84 * exp(-s * s);
  c += (exp(-abs(d - .0015) / .0024) * vec3(.62, .95, .84) * .9 + exp(d / .030) * .30 * vec3(.20, .74, .55) + exp(d / .10) * .065 * vec3(.16, .62, .50)) * power;
  c = pow(1. - exp(-(c + vec3(.004, .006, .007)) * 1.35), vec3(.96));
  c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 128.; // evita bandas en lo oscuro
  gl_FragColor = vec4(c, 1.) * inside;
}`;

const still = matchMedia('(prefers-reduced-motion: reduce)'), wide = matchMedia('(min-aspect-ratio: 3/4)');
const canvas = document.createElement('canvas'), maps = ['lights', 'land', 'clouds'].map((name) => Object.assign(new Image(), { name }));
let gl = null, at = null, turn = 0, drift = 0, speed = 0, last = 0;

function setup() {
  gl = canvas.getContext('webgl', { antialias: false, depth: false, powerPreference: 'low-power' });
  if (!gl || gl.getParameter(gl.MAX_TEXTURE_SIZE) < 4096) return false;
  const program = gl.createProgram();
  for (const [type, code] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, code); gl.compileShader(shader); gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { console.warn(gl.getProgramInfoLog(program)); return false; }
  gl.useProgram(program);
  at = Object.fromEntries(['center', 'R', 'radius', 'height', 'turn', 'drift'].map((n) => [n, gl.getUniformLocation(program, n)]));
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const p = gl.getAttribLocation(program, 'p');
  gl.enableVertexAttribArray(p); gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
  const sharp = gl.getExtension('EXT_texture_filter_anisotropic');
  maps.forEach((map, i) => {
    gl.activeTexture(gl.TEXTURE0 + i);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, gl.LUMINANCE, gl.UNSIGNED_BYTE, map);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (sharp) gl.texParameteri(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    gl.uniform1i(gl.getUniformLocation(program, map.name), i);
  });
  size();
  return true;
}

/** Coloca el planeta igual que `object-fit: cover; object-position: top` coloca la foto. */
function size() {
  if (!gl) return;
  const k = Math.min(devicePixelRatio || 1, 2), w = Math.round(canvas.clientWidth * k), h = Math.round(canvas.clientHeight * k);
  if (!w || !h) return;
  canvas.width = w; canvas.height = h;
  gl.viewport(0, 0, w, h);
  const v = wide.matches ? WIDE : TALL, W = Math.max(w, h * v.ratio), R = v.radius * W;
  gl.uniform2f(at.center, w / 2, (v.horizon * W) / v.ratio + R);
  gl.uniform1f(at.R, R); gl.uniform1f(at.radius, v.radius); gl.uniform1f(at.height, h);
  draw();
}
function draw() {
  gl.uniform1f(at.turn, (.5 - 99 / 360 + turn) % 1); // empieza sobre México, igual que la foto
  gl.uniform1f(at.drift, drift);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}
function tick(t) {
  requestAnimationFrame(tick);
  if (t - last < 32 || gl.isContextLost()) return; // 30 cuadros por segundo: se ve igual y gasta menos pila
  const dt = Math.min(t - last, 100) / 1000;
  last = t;
  const goal = still.matches || document.body.classList.contains('off') ? 0 : 1; // apagada, el planeta se va deteniendo
  speed += (goal - speed) * Math.min(1, dt * 1.5);
  if (speed < .002) return;
  turn = (turn + (dt / TURN) * speed) % 1;
  drift = (drift + (dt / TURN) * speed * .08) % 1; // las nubes van un poco aparte
  draw();
}

async function start() {
  await Promise.all(maps.map((m) => { m.crossOrigin = 'anonymous'; m.src = `map-${m.name}.webp`; return m.decode(); }));
  document.querySelector('#scene picture').after(canvas);
  try { if (!setup()) { canvas.remove(); return; } } catch (e) { console.warn(e); canvas.remove(); return; }
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); canvas.className = ''; });
  canvas.addEventListener('webglcontextrestored', () => { if (setup()) canvas.className = 'on'; });
  new ResizeObserver(size).observe(canvas);
  wide.addEventListener('change', size);
  canvas.className = 'on';
  requestAnimationFrame(tick);
}
if (!still.matches) start().catch((e) => console.warn(e));
