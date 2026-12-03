import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTrackStore } from "./tracks.js";

test("seed loads Batch 31-40 + M3 Batch 21-30 idempotently across 5 genres", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ps06-lib-seed-"));
  try {
    const lib = createTrackStore(null, { mediaDir: dir });
    const first = await lib.seed();
    assert.ok(first.total >= 20, `expected >= 20 tracks, got ${first.total}`);
    assert.equal(first.inserted, first.total);

    // Idempotent second run inserts 0 duplicates
    const second = await lib.seed();
    assert.equal(second.inserted, 0);

    const listed = await lib.listTracks({ page: 1, limit: 50 });
    assert.equal(listed.total, first.total);
    const genres = new Set(listed.items.map((t) => t.genre));
    assert.equal(genres.size, 5);
    for (const item of listed.items) {
      assert.ok(item.id && item.title && item.artist && item.licence && item.durationMs > 0);
      assert.equal(item.storageKey, undefined);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("listTracks supports search by title, artist, genre, mood and paging", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ps06-lib-search-"));
  try {
    const lib = createTrackStore(null, { mediaDir: dir });
    await lib.seed();

    const byTitle = await lib.listTracks({ search: "Solstice" });
    assert.equal(byTitle.total, 1);
    assert.equal(byTitle.items[0].id, "31");

    const byGenre = await lib.listTracks({ genre: "electronic" });
    assert.ok(byGenre.total >= 4);
    assert.ok(byGenre.items.every((t) => t.genre === "Electronic"));

    const byMood = await lib.listTracks({ mood: "retro" });
    assert.equal(byMood.total, 1);
    assert.equal(byMood.items[0].title, "Starlight Cassette");

    const page1 = await lib.listTracks({ page: 1, limit: 5 });
    const page2 = await lib.listTracks({ page: 2, limit: 5 });
    assert.equal(page1.items.length, 5);
    assert.equal(page2.items.length, 5);
    assert.notEqual(page1.items[0].id, page2.items[0].id);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("getPlayable enforces active status, stored licence, and private room visibility", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ps06-lib-playable-"));
  try {
    const lib = createTrackStore(null, { mediaDir: dir });
    await lib.createTrack({
      id: "priv-1",
      title: "Secret Room Jam",
      artist: "Host",
      durationMs: 15000,
      genre: "Lo-fi",
      moods: ["chill"],
      licence: "OWN",
      attribution: "Host",
      roomCode: "JAM42",
      active: true,
    });
    await lib.createTrack({
      id: "unlic-1",
      title: "No Licence",
      artist: "Anon",
      durationMs: 15000,
      genre: "Lo-fi",
      moods: [],
      licence: "",
      attribution: "Anon",
      active: true,
    });
    await lib.createTrack({
      id: "dead-1",
      title: "Deactivated",
      artist: "Anon",
      durationMs: 15000,
      genre: "Lo-fi",
      moods: [],
      licence: "CC0",
      attribution: "Anon",
      active: false,
    });

    await assert.rejects(() => lib.getPlayable("missing"), { status: 404 });
    await assert.rejects(() => lib.getPlayable("unlic-1"), { status: 403 });
    await assert.rejects(() => lib.getPlayable("dead-1"), { status: 403 });
    await assert.rejects(() => lib.getPlayable("priv-1"), { status: 403 });
    await assert.rejects(() => lib.getPlayable("priv-1", "OTHER"), { status: 403 });

    const ok = await lib.getPlayable("priv-1", "jam42");
    assert.equal(ok.id, "priv-1");
    assert.equal(ok.roomCode, "JAM42");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
