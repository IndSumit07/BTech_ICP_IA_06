// Deterministic original PCM WAV + SVG cover generator for Batch 31–40 (Member 4).
// Run: node docs/library/catalogue.mjs <output-directory>
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

export const BATCH_31_40_SPECS = [
  { id: "31", title: "Solstice Drift", genre: "Ambient", moods: ["calm", "focus"], bpm: 74, baseMidi: 48, scale: [0, 2, 4, 7, 9, 11], bars: 8, hue: 195 },
  { id: "32", title: "Rain on Asphalt", genre: "Lo-fi", moods: ["chill", "night"], bpm: 80, baseMidi: 50, scale: [0, 3, 5, 7, 10, 12], bars: 8, hue: 225 },
  { id: "33", title: "Neon Circuit", genre: "Electronic", moods: ["energetic", "bright"], bpm: 118, baseMidi: 52, scale: [0, 2, 4, 7, 9, 12], bars: 12, hue: 145 },
  { id: "34", title: "Velvet Horizon", genre: "Downtempo", moods: ["warm", "chill"], bpm: 86, baseMidi: 45, scale: [0, 3, 5, 7, 10, 14], bars: 8, hue: 28 },
  { id: "35", title: "Starlight Cassette", genre: "Synthpop", moods: ["upbeat", "retro"], bpm: 112, baseMidi: 55, scale: [0, 2, 4, 5, 7, 9, 11], bars: 12, hue: 305 },
  { id: "36", title: "Glass Meadow", genre: "Ambient", moods: ["calm", "warm"], bpm: 72, baseMidi: 47, scale: [0, 2, 4, 7, 9, 12], bars: 8, hue: 170 },
  { id: "37", title: "Subway Dusk", genre: "Lo-fi", moods: ["chill", "focus"], bpm: 82, baseMidi: 49, scale: [0, 3, 5, 7, 8, 10], bars: 8, hue: 255 },
  { id: "38", title: "Kinetic Pulse", genre: "Electronic", moods: ["energetic", "focus"], bpm: 122, baseMidi: 53, scale: [0, 2, 3, 7, 9, 12], bars: 12, hue: 120 },
  { id: "39", title: "Saffron Tide", genre: "Downtempo", moods: ["warm", "night"], bpm: 88, baseMidi: 46, scale: [0, 2, 5, 7, 9, 12], bars: 8, hue: 40 },
  { id: "40", title: "Prism Arcade", genre: "Synthpop", moods: ["upbeat", "bright"], bpm: 114, baseMidi: 57, scale: [0, 2, 4, 7, 9, 12], bars: 12, hue: 335 },
];

export function renderTrackAudioBuffer(spec, sampleRate = 22050) {
  const beatSec = 60 / spec.bpm;
  const totalBeats = spec.bars * 4;
  const frames = Math.floor(sampleRate * beatSec * totalBeats);
  const audio = Buffer.alloc(44 + 2 * frames);

  audio.write("RIFF", 0);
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

  const chordProgression = [0, 5, 7, 3];
  for (let i = 0; i < frames; i++) {
    const t = i / sampleRate;
    const beatIdx = Math.floor(t / beatSec);
    const phase = t - beatIdx * beatSec;
    const chordStep = chordProgression[Math.floor(beatIdx / 4) % chordProgression.length];
    const rootFreq = 440 * Math.pow(2, (spec.baseMidi + chordStep - 69) / 12);

    const degree = spec.scale[(beatIdx * 2 + Math.floor(beatIdx / 2)) % spec.scale.length];
    const leadFreq = rootFreq * 2 * Math.pow(2, degree / 12);
    const fifthFreq = rootFreq * 1.5;

    const env = Math.min(1, phase / 0.015, Math.max(0, (beatSec - phase) / 0.035));
    const fadeTail = Math.min(1, (frames - i) / (sampleRate * 0.8));

    const lead = Math.sin(2 * Math.PI * leadFreq * t) * Math.exp(-3.2 * phase);
    const pad = 0.35 * Math.sin(2 * Math.PI * fifthFreq * t);
    const bass = 0.55 * Math.sin(2 * Math.PI * rootFreq * t) * Math.exp(-1.8 * phase);

    const sample = Math.max(-1, Math.min(1, 0.42 * env * fadeTail * (lead + pad + bass)));
    audio.writeInt16LE(Math.round(sample * 32767), 44 + i * 2);
  }

  return {
    audio,
    durationMs: Math.round((frames * 1000) / sampleRate),
  };
}

export function renderCoverSvg(spec) {
  const h1 = spec.hue;
  const h2 = (spec.hue + 48) % 360;
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240">',
    `<defs><linearGradient id="g${spec.id}" x1="0" y1="0" x2="1" y2="1">`,
    `<stop offset="0%" stop-color="hsl(${h1},55%,18%)"/>`,
    `<stop offset="100%" stop-color="hsl(${h2},60%,32%)"/>`,
    "</linearGradient></defs>",
    `<rect width="240" height="240" rx="24" fill="url(#g${spec.id})"/>`,
    `<circle cx="120" cy="120" r="70" fill="none" stroke="hsl(${h1},80%,65%)" stroke-width="6" opacity="0.85"/>`,
    `<circle cx="120" cy="120" r="34" fill="hsl(${h2},75%,62%)" opacity="0.9"/>`,
    `<circle cx="120" cy="120" r="10" fill="#0b0f16"/>`,
    "</svg>",
  ].join("");
}

export async function generateBatch31To40(dir) {
  await mkdir(dir, { recursive: true });
  const manifest = [];
  for (const spec of BATCH_31_40_SPECS) {
    const { audio, durationMs } = renderTrackAudioBuffer(spec);
    const coverSvg = renderCoverSvg(spec);
    const audioFile = `${spec.id}.wav`;
    const coverFile = `${spec.id}.svg`;
    await writeFile(join(dir, audioFile), audio);
    await writeFile(join(dir, coverFile), coverSvg, "utf8");
    manifest.push({
      id: spec.id,
      title: spec.title,
      artist: "PulseSync Library Ensemble",
      genre: spec.genre,
      moods: spec.moods,
      durationMs,
      source: "OWN",
      licence: "CC0-1.0 / Original project audio and SVG artwork for PS06",
      attribution: "PulseSync Library Ensemble (Member 4 deterministic synth)",
      audioFile,
      coverFile,
    });
  }
  await writeFile(join(dir, "tracks.json"), JSON.stringify(manifest, null, 2));
  return manifest;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/"))) {
  const dir = process.argv[2];
  if (!dir) {
    throw new Error("Usage: node docs/library/catalogue.mjs OUTPUT_DIRECTORY");
  }
  await generateBatch31To40(dir);
}
