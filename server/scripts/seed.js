import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { storeAudioAsset } from "../src/features/library/uploads.js";
import mongoose from "mongoose";
import { composeApp } from "../src/app/compose.js";
import { loadConfig, loadEnv } from "../src/app/security.js";

async function uploadSeedMedia(library, cloudinaryUrl) {
  const tracks = await library.store.model
    .find({ createdBy: "seed", storageProvider: "local" })
    .sort({ sizeBytes: 1 })
    .lean();
  let completed = 0;
  async function upload(track) {
    const buffer = await readFile(join(library.assetDir, track.storageKey));
    const file = { originalname: track.storageKey, buffer };
    console.log(
      `Uploading ${track.id} � ${track.title} (${buffer.length} bytes)`,
    );
    const stored = await storeAudioAsset(
      track.id,
      file,
      track.mimeType,
      library,
      { cloudinaryUrl },
    );
    await library.updateTrack(track.id, {
      storageProvider: stored.storageProvider,
      storageKey: stored.storageKey,
      storageFormat: stored.format,
      sizeBytes: stored.sizeBytes,
    });
    console.log(`Uploaded ${++completed}/${tracks.length} � ${track.title}`);
  }
  for (let i = 0; i < tracks.length; i += 3) {
    const results = await Promise.allSettled(
      tracks.slice(i, i + 3).map(upload),
    );
    const failure = results.find((result) => result.status === "rejected");
    if (failure) throw failure.reason;
  }
  return completed;
}

async function runSeed() {
  loadEnv();
  const config = loadConfig();

  await mongoose.connect(config.mongoUri);
  try {
    const { features } = await composeApp({
      config,
      mongooseInstance: mongoose,
    });
    const summary = {};
    for (const { name, feature } of features) {
      if (process.argv.includes("--catalogue-only") && name !== "library")
        continue;
      if (typeof feature?.seed === "function") {
        summary[name] = await feature.seed();
        if (
          name === "library" &&
          config.cloudinaryUrl &&
          process.argv.includes("--cloud-media")
        ) {
          summary[name].uploadedToCloudinary = await uploadSeedMedia(
            feature.trackStore,
            config.cloudinaryUrl,
          );
        }
      }
    }
    console.log("Seed completed:", JSON.stringify(summary, null, 2));
  } finally {
    await mongoose.disconnect();
  }
}

runSeed().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
