"""Baja precios históricos reales incluidos en dos paquetes de PyPI (skfolio y arch).

No instala ni ejecuta esos paquetes: solo saca los CSV del .whl y los deja en data/.
"""
import gzip, io, pathlib, subprocess, sys, tempfile, zipfile

WANTED = {
    "skfolio==1.18.8": ["skfolio/datasets/data/sp500_dataset.csv.gz", "skfolio/datasets/data/sp500_index.csv.gz"],
    "arch==9.0.0": ["arch/data/frenchdata/frenchdata.csv.gz"],
}
out = pathlib.Path(__file__).resolve().parent.parent / "data"
out.mkdir(exist_ok=True)
for package, files in WANTED.items():
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run([sys.executable, "-m", "pip", "download", "-q", "--no-deps", "--only-binary=:all:", "-d", tmp, package], check=True)
        with zipfile.ZipFile(next(pathlib.Path(tmp).glob("*.whl"))) as wheel:
            for name in files:
                target = out / pathlib.Path(name).name.removesuffix(".gz")
                target.write_bytes(gzip.decompress(wheel.read(name)))
                print("listo:", target)
