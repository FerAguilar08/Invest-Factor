# Hace las imágenes de fondo de mobile/: la Tierra de noche vista desde el espacio.
# Texturas: NASA Black Marble (dominio público) y nubes, tomadas del paquete three-globe de npm (MIT).
# python3 make-earth.py <earth-night.jpg> <clouds.png> <carpeta de salida>
import sys
import numpy as np
from PIL import Image, ImageFilter

night = Image.open(sys.argv[1]).convert('RGB').resize((4096, 2048))
out = sys.argv[3]
lum = np.asarray(night, dtype=np.float32).mean(-1) / 255
# Lo parejo y extenso es suelo (el Sahara es claro); lo que sobresale en puntos son ciudades.
small = Image.fromarray((lum * 255).astype(np.uint8)).resize((2048, 1024), Image.BOX)
ground = small.filter(ImageFilter.MinFilter(21)).filter(ImageFilter.MaxFilter(45)).filter(ImageFilter.GaussianBlur(6))
ground = np.asarray(ground.resize((4096, 2048), Image.BICUBIC), dtype=np.float32) / 255
city = np.clip((lum - np.maximum(ground, .12) - .06) / .42, 0, 1)**1.1
land = np.clip(np.minimum(lum, ground + .06) - .085, 0, .15) / .15
sky = Image.open(sys.argv[2]).convert('RGBA')
sky = Image.alpha_composite(Image.new('RGBA', sky.size, (0, 0, 0, 255)), sky).convert('L').resize((2048, 1024), Image.LANCZOS)
sky = np.asarray(sky.resize((4096, 2048), Image.BICUBIC), dtype=np.float32) / 255
# Un canal por capa: ciudades, suelo y nubes. También los usa mobile/globe.js.
tex = np.stack([city, land, sky], -1).astype(np.float32)
TH, TW = tex.shape[:2]


def sample(lat, lon):
    """Interpolación bicúbica (Catmull-Rom) para que las luces no se vean cuadradas."""
    x = (lon / (2 * np.pi) + 0.5) * TW - 0.5
    y = (0.5 - lat / np.pi) * TH - 0.5
    x0, y0 = np.floor(x).astype(int), np.floor(y).astype(int)
    fx, fy = (x - x0)[..., None], (y - y0)[..., None]
    w = lambda t: (-.5 * t + t**2 - .5 * t**3, 1 - 2.5 * t**2 + 1.5 * t**3, .5 * t + 2 * t**2 - 1.5 * t**3, -.5 * t**2 + .5 * t**3)
    wx, wy, acc = w(fx), w(fy), 0
    for j in range(4):
        yy = np.clip(y0 + j - 1, 0, TH - 1)
        acc = acc + wy[j] * sum(wx[i] * tex[yy, (x0 + i - 1) % TW] for i in range(4))
    return np.clip(acc, 0, 1)


def render(name, W, H, horizon, radius, lat0, lon0, tilt, quality):
    """`horizon`: altura del borde de la Tierra (0 a 1). `radius`: radio en anchos de imagen."""
    s = 2
    w, h = W * s // 2, H * s // 2
    R = radius * w
    px, py = np.meshgrid(np.arange(w) + .5 - w / 2, np.arange(h) + .5 - horizon * h - R)
    X, Y = px / R, -py / R
    r2 = X**2 + Y**2
    r = np.sqrt(r2)
    Z = np.sqrt(np.clip(1 - r2, 0, 1))
    # Se inclina la esfera para que el lugar elegido quede justo debajo del borde.
    a = np.radians(tilt)
    y1, z1 = Y * np.cos(a) - Z * np.sin(a), Y * np.sin(a) + Z * np.cos(a)
    b = np.radians(lat0)
    y2, z2 = y1 * np.cos(b) + z1 * np.sin(b), -y1 * np.sin(b) + z1 * np.cos(b)
    lat, lon = np.arcsin(np.clip(y2, -1, 1)), np.arctan2(X, z2) + np.radians(lon0)
    c = sample(lat, lon)
    city, land, sky = c[..., :1], c[..., 1:2], c[..., 2:]
    land = np.array([.002, .004, .005]) + land * np.array([.026, .035, .035]) + sky * np.array([.052, .078, .084])
    light = np.array([1.0, .66, .32]) * (1 - city) + np.array([1.0, .90, .70]) * city
    edge = np.clip(Z / .45, 0, 1)[..., None]  # cerca del borde se ve a través de más aire
    img = (land + city * light * 2.6 * (1 - .5 * sky)) * (.25 + .75 * edge)
    inside = np.clip((1 - r) * R + .5, 0, 1)[..., None]
    img *= inside
    # Resplandor de las ciudades.
    glow = Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8))
    for size, k in ((w / 300, .55), (w / 60, .5)):
        img = img + np.asarray(glow.filter(ImageFilter.GaussianBlur(size)), dtype=np.float32) / 255 * k * inside
    # Aire iluminado: una línea fina y su halo, más fuerte al centro.
    d = (r - 1) * radius
    side = np.exp(-((X * radius - .2) / .42)**2)  # la luz entra por la derecha, como antes de amanecer
    power = (.16 + .84 * side)[..., None]
    core = np.exp(-np.abs(d - .0015) / .0024)[..., None] * np.array([.62, .95, .84]) * .9
    halo = (np.where(d > 0, np.exp(-d / .020), np.exp(d / .030)) * .30)[..., None] * np.array([.20, .74, .55])
    far = (np.where(d > 0, np.exp(-d / .12), np.exp(d / .10)) * .065)[..., None] * np.array([.16, .62, .50])
    img = img + (core + halo + far) * power
    # Estrellas, pocas y de brillo distinto.
    rng = np.random.default_rng(4)
    stars = np.zeros((h, w), np.float32)
    n = int(w * h / 9000)
    stars[rng.integers(0, h, n), rng.integers(0, w, n)] = rng.random(n)**4
    stars = np.asarray(Image.fromarray((stars * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(.8)), dtype=np.float32) / 255 * 3.2
    img = img + (stars * (d > .02))[..., None]
    img = img + np.array([.004, .006, .007])
    img = 1 - np.exp(-img * 1.35)
    img = np.clip(img, 0, 1)**.96 + rng.normal(0, .0045, (h, w, 1))  # grano fino: evita bandas en lo oscuro
    Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8)).save(f'{out}/{name}', quality=quality, method=6)


render('earth.webp', 1170, 2532, .235, 1.02, 27, -99, 42, 80)
render('earth-wide.webp', 2400, 1500, .34, .78, 27, -99, 42, 80)
# Las capas completas, en grises, para que mobile/globe.js haga girar el planeta.
for name, layer, size, quality in (('lights', 0, (4096, 2048), 72), ('land', 1, (1024, 512), 70), ('clouds', 2, (2048, 1024), 45)):
    Image.fromarray((tex[..., layer] * 255).round().astype(np.uint8)).resize(size, Image.LANCZOS).save(f'{out}/map-{name}.webp', quality=quality, method=6)
