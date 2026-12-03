// Run with an output directory to render the ten original audio and cover assets.
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
const dir = process.argv[2];
if (!dir)
  throw Error("Usage: node docs/community/catalogue.mjs OUTPUT_DIRECTORY");
await mkdir(dir, { recursive: true });
const titles = [
  "Ochre Lights",
  "Night Platform",
  "Orchid Rain",
  "Copper Steps",
  "Cobalt Sky",
  "Mint Arcade",
  "Violet Loop",
  "Glass Harbour",
  "Amber Echo",
  "Blue Hour",
];
const genres = ["Ambient", "Lo-fi", "Electronic", "Downtempo", "Synthpop"];
const scale = [0, 2, 4, 7, 9, 12];
const sampleRate = 22050,
  manifest = [];
for (const [index, title] of titles.entries()) {
  const id = String(21 + index),
    beat = 60 / (76 + index * 3),
    frames = Math.floor(sampleRate * beat * 32);
  const audio = Buffer.alloc(44 + 2 * frames);
  audio.write("RIFF");
  audio.writeUInt32LE(audio.length - 8, 4);
  audio.write("WAVEfmt ", 8);
  audio.writeUInt32LE(16, 16);
  audio.writeUInt16LE(1, 20);
  audio.writeUInt16LE(1, 22);
  audio.writeUInt32LE(sampleRate, 24);
  audio.writeUInt32LE(sampleRate * 2, 28);
  audio.writeUInt16LE(2, 32);
  audio.writeUInt16LE(16, 34);
  audio.write("data", 36);
  audio.writeUInt32LE(frames * 2, 40);
  for (let i = 0; i < frames; i++) {
    const t = i / sampleRate,
      n = Math.floor(t / beat),
      phase = t - n * beat;
    const root =
      130.81 * Math.pow(2, (index + [0, 5, 2, 7][Math.floor(n / 8)]) / 12);
    const pitch =
      root *
      2 *
      Math.pow(
        2,
        scale[
          (n * ((index % 3) + 1) + Math.floor(n / 4) + index) % scale.length
        ] / 12,
      );
    const attack = Math.min(1, phase / 0.02, (beat - phase) / 0.04);
    const lead = Math.sin(2 * Math.PI * pitch * phase) * Math.exp(-4 * phase);
    const bass = Math.sin(2 * Math.PI * root * phase) * Math.exp(-2 * phase);
    audio.writeInt16LE(
      Math.round(
        10000 *
          attack *
          (lead + 0.45 * bass) *
          Math.min(1, (frames - i) / sampleRate),
      ),
      44 + i * 2,
    );
  }
  await writeFile(join(dir, id + ".wav"), audio);
  const cover =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160"><rect width="160" height="160" fill="hsl(' +
    index * 34 +
    ',45%,20%)"/><circle cx="' +
    (30 + index * 10) +
    '" cy="80" r="45" fill="hsl(' +
    index * 34 +
    ',70%,65%)"/></svg>';
  await writeFile(join(dir, id + ".svg"), cover);
  manifest.push({
    id,
    title,
    artist: "PS06 Community Synth",
    genre: genres[index % 5],
    moods: ["calm"],
    durationMs: Math.round((frames * 1000) / sampleRate),
    source: "OWN",
    licence: "Original project audio and artwork for PS06 use",
    attribution: "PS06 Community Synth (procedurally generated)",
    audioFile: id + ".wav",
    coverFile: id + ".svg",
  });
}
await writeFile(join(dir, "tracks.json"), JSON.stringify(manifest, null, 2));
