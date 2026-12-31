// Precios históricos reales que vienen dentro de dos paquetes públicos de PyPI.
// Se baja el archivo, se comprueba su huella y solo se sacan los CSV: no se instala ni ejecuta nada.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { gunzipSync, inflateRawSync } from 'node:zlib';

const SOURCES = [
  {
    url: 'https://files.pythonhosted.org/packages/76/1c/eb6f38856fe1160ffcc86620abcfec2d927078513d813eefaab37e428dd2/skfolio-1.18.8-py3-none-any.whl',
    sha256: '862868bd65b1aa6120e815e3156fb5d3440adc6d717808710999b1d0aaa5b052',
    files: ['skfolio/datasets/data/sp500_dataset.csv.gz', 'skfolio/datasets/data/sp500_index.csv.gz'],
  },
  {
    url: 'https://files.pythonhosted.org/packages/8f/b5/bb4e8a02ea23f6ee5561685c82e2cd3c4860dc2bb77de0585e6e33416ec0/arch-9.0.0-cp313-cp313-manylinux2014_x86_64.manylinux_2_17_x86_64.manylinux_2_28_x86_64.whl',
    sha256: '6695047576ba188ed1fe3b0fc130c7a40f6430d70119cdd7570c4d8745fc3c8f',
    files: ['arch/data/frenchdata/frenchdata.csv.gz'],
  },
];
export const DATA_DIR = new URL('../data/', import.meta.url);

export function readZip(zip, name) {
  let end = zip.length - 22;
  while (end >= 0 && zip.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error('El archivo descargado no es un zip.');
  let at = zip.readUInt32LE(end + 16);
  for (let i = zip.readUInt16LE(end + 10); i > 0; i--) {
    const nameSize = zip.readUInt16LE(at + 28);
    if (zip.toString('utf8', at + 46, at + 46 + nameSize) === name) {
      const local = zip.readUInt32LE(at + 42);
      const from = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const body = zip.subarray(from, from + zip.readUInt32LE(at + 20));
      return zip.readUInt16LE(at + 10) === 0 ? body : inflateRawSync(body);
    }
    at += 46 + nameSize + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  throw new Error(`Falta ${name} en la descarga.`);
}

/** Descarga lo que falte. Con `only`, solo la fuente que contiene ese CSV. */
export async function ensureHistory(only = null) {
  await mkdir(DATA_DIR, { recursive: true });
  for (const { url, sha256, files } of SOURCES) {
    const targets = files.map((f) => ({ f, csv: f.split('/').at(-1).replace('.gz', '') }));
    if (only && !targets.some((t) => t.csv === only)) continue;
    if (targets.every((t) => existsSync(new URL(t.csv, DATA_DIR)))) continue;
    const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new Error(`No se pudo bajar el historial (${res.status}).`);
    const zip = Buffer.from(await res.arrayBuffer());
    if (createHash('sha256').update(zip).digest('hex') !== sha256) throw new Error('El historial descargado no es el esperado.');
    for (const { f, csv } of targets) await writeFile(new URL(csv, DATA_DIR), gunzipSync(readZip(zip, f)));
  }
}
