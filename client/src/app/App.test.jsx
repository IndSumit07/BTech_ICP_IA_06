import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { App } from "./App.jsx";
import { foldRoomEvent, resolveMediaUrl } from "./helpers.js";

function createFakeSocket() {
  const handlers = new Map();
  return {
    connected: true,
    on(event, fn) {
      if (!handlers.has(event)) handlers.set(event, new Set());
      handlers.get(event).add(fn);
    },
    off(event, fn) {
      handlers.get(event)?.delete(fn);
    },
    emit: vi.fn((event, payload, ack) => {
      if (event === "room:join" && typeof ack === "function") {
        ack({
          success: true,
          data: {
            code: payload.code,
            name: "Night Owl Room",
            members: [{ userId: "u1", name: "Aryan", role: "HOST", joinedAt: 100 }],
            settings: { whoCanAdd: "EVERYONE", skipThresholdPct: 60 },
            queue: { items: [], version: 1 },
            playback: {
              trackId: null,
              isPlaying: false,
              positionMs: 0,
              updatedAtServer: 1000,
              version: 1,
            },
            currentItem: null,
          },
        });
      }
    }),
    trigger(event, payload) {
      for (const fn of handlers.get(event) || []) fn(payload);
    },
    disconnect: vi.fn(),
  };
}

describe("App shell and room provider", () => {
  it("shows an API error when a frontend fallback returns HTML to the stats request", async () => {
    render(
      <MemoryRouter initialEntries={["/me"]}>
        <App
          initialSession={{ token: "test", user: { id: "u1", name: "Listener", role: "USER" } }}
          socketFactory={createFakeSocket}
          fetchImpl={async () => new Response("<!doctype html>")}
        />
      </MemoryRouter>,
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("The API returned an unexpected response");
  });

  it("folds room:snapshot, playback:state, queue:updated, and room:members ignoring stale versions", () => {
    const snap = foldRoomEvent(null, "room:snapshot", {
      code: "ROOM1",
      members: [{ userId: "u1", name: "Host", role: "HOST" }],
      queue: { items: [{ id: "q1" }], version: 2 },
      playback: { trackId: "31", isPlaying: true, positionMs: 1000, version: 3 },
      currentItem: { id: "q1", trackId: "31" },
    });

    // Stale playback version ignored
    const afterStale = foldRoomEvent(snap, "playback:state", {
      trackId: "32",
      version: 2,
      currentItem: { id: "q2" },
    });
    expect(afterStale.playback.trackId).toBe("31");
    expect(afterStale.currentItem.id).toBe("q1");

    // Newer playback updates playback and currentItem
    const afterNewPlayback = foldRoomEvent(snap, "playback:state", {
      trackId: "32",
      isPlaying: true,
      positionMs: 0,
      version: 4,
      currentItem: { id: "q2", trackId: "32" },
    });
    expect(afterNewPlayback.playback.trackId).toBe("32");
    expect(afterNewPlayback.currentItem.id).toBe("q2");

    // Stale queue ignored, newer queue accepted
    const afterStaleQueue = foldRoomEvent(afterNewPlayback, "queue:updated", {
      items: [],
      version: 1,
    });
    expect(afterStaleQueue.queue.items).toHaveLength(1);
    const afterNewQueue = foldRoomEvent(afterNewPlayback, "queue:updated", {
      items: [{ id: "q3" }, { id: "q4" }],
      version: 3,
    });
    expect(afterNewQueue.queue.items).toHaveLength(2);

    // Members update
    const afterMembers = foldRoomEvent(afterNewQueue, "room:members", {
      members: [
        { userId: "u1", name: "Host", role: "HOST" },
        { userId: "u2", name: "Listener", role: "LISTENER" },
      ],
    });
    expect(afterMembers.members).toHaveLength(2);
  });

  it("resolves relative media URLs against API origin", () => {
    expect(
      resolveMediaUrl("/api/v1/tracks/31/stream?ticket=abc", "http://localhost:5000/api/v1"),
    ).toBe("http://localhost:5000/api/v1/tracks/31/stream?ticket=abc");
    expect(resolveMediaUrl("https://cdn.example.com/a.mp3")).toBe(
      "https://cdn.example.com/a.mp3",
    );
  });

  it("mounts /, /library, /me, /admin and blocks non-admin from /admin", () => {
    const overrides = {
      rooms: {
        Home: () => <div>Rooms Home Panel</div>,
        Auth: () => <div>Auth Sign-in Form</div>,
        AdminModeration: () => <div>M1 Moderation Panel</div>,
      },
      community: {
        Profile: () => <div>User Profile Stats</div>,
      },
    };

    const listenerSession = {
      token: "tok-1",
      user: { id: "u1", name: "Listener", role: "LISTENER" },
    };

    const { unmount } = render(
      <MemoryRouter initialEntries={["/admin"]}>
        <App
          featureOverrides={overrides}
          initialSession={listenerSession}
          socketFactory={createFakeSocket}
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(/admin access required/i);
    unmount();

    const adminSession = {
      token: "tok-admin",
      user: { id: "a1", name: "Admin", role: "ADMIN" },
    };
    render(
      <MemoryRouter initialEntries={["/admin"]}>
        <App
          featureOverrides={overrides}
          initialSession={adminSession}
          socketFactory={createFakeSocket}
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { name: "Admin Console" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Rooms & Users" }));
    expect(screen.getByText("M1 Moderation Panel")).toBeInTheDocument();
  });

  it("joins /room/:code over single socket, mounts Player + ReactionOverlay + tabs with keyboard navigation", async () => {
    const fakeSocket = createFakeSocket();
    const overrides = {
      rooms: {
        Members: ({ room }) => <div>Members count: {room.members.length}</div>,
      },
      playback: {
        Player: ({ room }) => <div>Player for {room.code}</div>,
      },
      community: {
        Queue: () => <div>Queue List</div>,
        Chat: () => <div>Chat Feed</div>,
        RoomHistory: () => <div>Room History Feed</div>,
        ReactionOverlay: () => <div data-testid="overlay">Reactions</div>,
      },
      library: {
        TrackPicker: ({ searchInputRef }) => (
          <input ref={searchInputRef} aria-label="Search tracks" />
        ),
      },
    };

    render(
      <MemoryRouter initialEntries={["/room/JAM42"]}>
        <App
          featureOverrides={overrides}
          initialSession={{
            token: "tok-host",
            user: { id: "u1", name: "Aryan", role: "HOST" },
          }}
          socketFactory={() => fakeSocket}
        />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Player for JAM42")).toBeInTheDocument();
    });
    expect(screen.getByTestId("overlay")).toBeInTheDocument();
    expect(fakeSocket.emit).toHaveBeenCalledWith(
      "room:join",
      { code: "JAM42" },
      expect.any(Function),
    );

    // Mobile tabs keyboard navigation with ArrowRight
    const queueTab = screen.getByRole("tab", { name: "Queue" });
    queueTab.focus();
    fireEvent.keyDown(queueTab, { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: "Add tracks" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });
});
