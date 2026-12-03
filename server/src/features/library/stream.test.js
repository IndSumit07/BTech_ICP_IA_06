import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { createTrackStore } from "./tracks.js";
import {
  computePreviewByteLimit,
  createStreamHandlers,
  parseByteRange,
  signStreamTicket,
  verifyStreamTicket,
} from "./stream.js";

function createMockRes() {
  const out = new PassThrough();
  const chunks = [];
  out.on("data", (c) => chunks.push(c));
  const headers = {};
  let statusCode = 200;
  let jsonBody = null;
  let ended = false;
  const res = Object.assign(out, {
    headers,
    getBodyBuffer() {
      return Buffer.concat(chunks);
    },
    status(code) {
      statusCode = code;
      return this;
    },
    setHeader(k, v) {
      headers[k.toLowerCase()] = v;
    },
    json(body) {
      jsonBody = body;
      ended = true;
      return this;
    },
    end() {
      ended = true;
      PassThrough.prototype.end.call(this);
      return this;
    },
  });
  Object.defineProperties(res, {
    statusCode: { get: () => statusCode },
    jsonBody: { get: () => jsonBody },
    ended: { get: () => ended },
  });
  return res;
}

test("stream ticket signing rejects expired and mismatched track tickets", () => {
  const secret = "test-secret";
  const token = signStreamTicket(
    { trackId: "31", userId: "u1", code: "JAM1", preview: false },
    secret,
    60,
    10000,
  );
  const ok = verifyStreamTicket(token, "31", secret, 20000);
  assert.equal(ok.trackId, "31");
  assert.equal(ok.code, "JAM1");

  // Expired
  assert.throws(
    () => verifyStreamTicket(token, "31", secret, 80000),
    { status: 401, code: "TICKET_EXPIRED" },
  );

  // Track mismatch
  assert.throws(
    () => verifyStreamTicket(token, "32", secret, 20000),
    { status: 403, code: "TICKET_MISMATCH" },
  );
});

test("parseByteRange and preview byte limit handle Range seeking and 10s cap", () => {
  assert.deepEqual(parseByteRange("bytes=0-99", 1000), {
    partial: true,
    start: 0,
    end: 99,
  });
  assert.deepEqual(parseByteRange("bytes=500-", 1000), {
    partial: true,
    start: 500,
    end: 999,
  });
  assert.equal(parseByteRange("bytes=1000-1200", 1000), null);

  const limit = computePreviewByteLimit(1000000, 25000, 10000);
  assert.equal(limit, 400000);
});

test("streamTrack serves 206 Partial Content on Range seek and blocks past 10s preview", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ps06-stream-test-"));
  try {
    const store = createTrackStore(null, { mediaDir: dir });
    await store.seed();

    const ctx = {
      ports: {
        rooms: {
          read: async (code) => ({ code, members: [{ userId: "u1", role: "LISTENER" }] }),
          requireMember: async (room, userId) => {
            const m = room.members.find((x) => x.userId === userId);
            if (!m) throw Object.assign(new Error("Not a member"), { status: 403 });
            return m;
          },
        },
      },
    };

    const handlers = createStreamHandlers(store, ctx, { secret: "sec", ttlSec: 120 });

    // Issue preview ticket
    const ticketRes = createMockRes();
    let nextErr = null;
    await handlers.issueTicket(
      { user: { id: "u1" }, params: { id: "31" }, body: { preview: true } },
      ticketRes,
      (e) => { nextErr = e; },
    );
    assert.equal(nextErr, null);
    assert.equal(ticketRes.jsonBody.success, true);
    const ticket = new URL("http://x" + ticketRes.jsonBody.data.url).searchParams.get("ticket");

    // Range seek inside 10s preview succeeds with 206
    const streamRes = createMockRes();
    await new Promise((resolve, reject) => {
      streamRes.on("finish", resolve);
      streamRes.on("error", reject);
      handlers.streamTrack(
        { params: { id: "31" }, query: { ticket }, headers: { range: "bytes=0-1023" } },
        streamRes,
        (e) => { if (e) reject(e); },
      );
    });
    assert.equal(streamRes.statusCode, 206);
    assert.equal(streamRes.headers["accept-ranges"], "bytes");
    assert.equal(streamRes.getBodyBuffer().length, 1024);

    // Seeking past 10s preview limit returns 416
    const pastRes = createMockRes();
    await handlers.streamTrack(
      { params: { id: "31" }, query: { ticket }, headers: { range: "bytes=900000-900500" } },
      pastRes,
      (e) => { nextErr = e; },
    );
    assert.equal(pastRes.statusCode, 416);

    // Non-member rejected for full room ticket
    const denyRes = createMockRes();
    await handlers.issueTicket(
      { user: { id: "outsider" }, params: { id: "31" }, body: { code: "JAM1", preview: false } },
      denyRes,
      (e) => { nextErr = e; },
    );
    assert.equal(nextErr.status, 403);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("authenticated cloud track serves only the requested bytes on an upstream cache miss", async t => {
  const store=createTrackStore(null);
  await store.createTrack({id:"cloud-test",active:true,licence:"Original",durationMs:20000,
    sizeBytes:64000,storageKey:"pulsesync/tracks/cloud-test",storageProvider:"cloudinary",storageFormat:"wav"});
  const ticket=signStreamTicket({trackId:"cloud-test",userId:"u1",preview:true},"test");
  t.mock.method(globalThis,"fetch",async (url,{headers})=>{
    assert.match(url,/\/video\/authenticated\/s--/);
    assert.equal(headers.Range,"bytes=20-30");
    return new Response(Uint8Array.from({length:64},(_,i)=>i));
  });
  const handlers=createStreamHandlers(store,{config:{cloudinaryUrl:"cloudinary://test:secret@music"}},{secret:"test"});
  const res=createMockRes();
  await handlers.streamTrack({params:{id:"cloud-test"},query:{ticket},headers:{range:"bytes=20-30"}},res,e=>{throw e;});
  assert.equal(res.statusCode,206);
  assert.deepEqual([...res.getBodyBuffer()],Array.from({length:11},(_,i)=>20+i));
});
