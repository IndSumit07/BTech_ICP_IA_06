// Run with the dev dependencies in integration.md installed.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { JSDOM } = require("jsdom");
const esbuild = require("esbuild");
const path = require("node:path");
const Module = require("node:module");
const React = require("react");
const { act } = React;
test("listener vote shows optimistic feedback and rolls back a denied command", async (t) => {
  const dom = new JSDOM('<div id="root"></div>', { url: "http://localhost" });
  global.window = dom.window;
  global.document = dom.window.document;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const { createRoot } = require("react-dom/client");
  const entry = path.resolve(
    __dirname,
    "../../client/src/features/community/Queue.jsx",
  );
  const bundle = esbuild.buildSync({
    entryPoints: [entry],
    format: "cjs",
    bundle: true,
    external: ["react"],
    write: false,
  });
  const compiled = new Module(entry, module);
  compiled.paths = module.paths;
  compiled._compile(bundle.outputFiles[0].text, entry);
  const root = createRoot(document.querySelector("#root"));
  t.after(async () => {
    await act(() => root.unmount());
    dom.window.close();
  });
  let finish;
  const socket = {
    connected: true,
    on() {},
    off() {},
    timeout() {
      return this;
    },
    emitWithAck() {
      return new Promise((resolve) => {
        finish = resolve;
      });
    },
  };
  const props = {
    session: { user: { id: "a" } },
    socket,
    media: { track: async () => ({ title: "Glass Harbour", artist: "PS06" }) },
    room: {
      code: "JAM",
      members: [{ userId: "a", role: "LISTENER", name: "Alice" }],
      queue: {
        version: 0,
        items: [{ id: "1", trackId: "28", addedBy: "a", votes: [] }],
      },
    },
  };
  await act(() =>
    root.render(React.createElement(compiled.exports.Queue, props)),
  );
  const vote = document.querySelector("[aria-pressed]");
  assert.match(document.body.textContent, /Glass Harbour/);
  await act(() => vote.click());
  assert.equal(vote.getAttribute("aria-pressed"), "true");
  await act(() =>
    finish({ success: false, error: { message: "Room closed" } }),
  );
  assert.equal(vote.getAttribute("aria-pressed"), "false");
  assert.match(document.body.textContent, /Room closed/);
});
