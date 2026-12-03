import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTrackStore } from "./tracks.js";
import { createUploadHandlers, extractWavDurationMs, validateUploadMetadata } from "./uploads.js";
import { BATCH_31_40_SPECS, renderTrackAudioBuffer } from "../../../../docs/library/catalogue.mjs";

function mockRes() {
  const state = { status: 200, body: null };
  return {
    status(c) {
      state.status = c;
      return this;
    },
    json(b) {
      state.body = b;
      return this;
    },
    get state() {
      return state;
    },
  };
}

test("extractWavDurationMs reads real WAV header duration and rejects missing licence/MIME", () => {
  const { audio, durationMs } = renderTrackAudioBuffer(BATCH_31_40_SPECS[0]);
  const extracted = extractWavDurationMs(audio);
  assert.ok(Math.abs(extracted - durationMs) <= 5);

  assert.throws(
    () =>
      validateUploadMetadata(
        { title: "Test", artist: "Artist", genre: "Ambient", licence: "" },
        { buffer: audio, mimetype: "audio/wav" },
      ),
    { status: 400, code: "LICENCE_REQUIRED" },
  );

  assert.throws(
    () =>
      validateUploadMetadata(
        { title: "Test", artist: "Artist", genre: "Ambient", licence: "CC0" },
        { buffer: audio, mimetype: "application/exe" },
      ),
    { status: 400, code: "UNSUPPORTED_MIME" },
  );
});

test("non-admin global upload is rejected with 403 while admin upload and host private upload succeed", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ps06-upload-test-"));
  try {
    const store = createTrackStore(null, { mediaDir: dir });
    const ctx = {
      ports: {
        rooms: {
          read: async (code) => ({
            code,
            members: [
              { userId: "host1", role: "HOST" },
              { userId: "dj1", role: "DJ" },
            ],
          }),
          requireMember: async (room, userId) => {
            const m = room.members.find((x) => x.userId === userId);
            if (!m) throw Object.assign(new Error("Forbidden"), { status: 403 });
            return m;
          },
        },
      },
    };
    const handlers = createUploadHandlers(store, ctx, { allowLocalUpload: true });
    const { audio } = renderTrackAudioBuffer(BATCH_31_40_SPECS[1]);

    // Non-admin global upload -> 403
    let err = null;
    await handlers.adminUpload(
      {
        user: { id: "u1", role: "LISTENER" },
        body: { title: "X", artist: "Y", genre: "Lo-fi", licence: "CC0" },
        file: { buffer: audio, mimetype: "audio/wav" },
      },
      mockRes(),
      (e) => { err = e; },
    );
    assert.equal(err.status, 403);

    // Admin global upload -> 201
    const adminRes = mockRes();
    err = null;
    await handlers.adminUpload(
      {
        user: { id: "admin1", role: "ADMIN" },
        body: { title: "Admin Track", artist: "Admin", genre: "Lo-fi", licence: "CC0" },
        file: { buffer: audio, mimetype: "audio/wav" },
      },
      adminRes,
      (e) => { err = e; },
    );
    assert.equal(err, null);
    assert.equal(adminRes.state.status, 201);
    assert.equal(adminRes.state.body.data.title, "Admin Track");

    // Non-host (DJ) room private upload -> 403
    err = null;
    await handlers.hostRoomUpload(
      {
        user: { id: "dj1", role: "LISTENER" },
        params: { code: "ROOM9" },
        body: { title: "DJ Private", artist: "DJ", genre: "Lo-fi", licence: "OWN" },
        file: { buffer: audio, mimetype: "audio/wav" },
      },
      mockRes(),
      (e) => { err = e; },
    );
    assert.equal(err.status, 403);

    // Host room private upload -> 201 and scoped to ROOM9
    const hostRes = mockRes();
    err = null;
    await handlers.hostRoomUpload(
      {
        user: { id: "host1", role: "LISTENER" },
        params: { code: "ROOM9" },
        body: { title: "Host Secret", artist: "Host", genre: "Lo-fi", licence: "OWN" },
        file: { buffer: audio, mimetype: "audio/wav" },
      },
      hostRes,
      (e) => { err = e; },
    );
    assert.equal(err, null);
    assert.equal(hostRes.state.status, 201);
    const createdId = hostRes.state.body.data.id;
    await assert.rejects(() => store.getPlayable(createdId, "OTHER"), { status: 403 });
    const ok = await store.getPlayable(createdId, "ROOM9");
    assert.equal(ok.roomCode, "ROOM9");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
