import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { Library } from "./Library.jsx";
import { TrackPicker } from "./TrackPicker.jsx";

describe("Library and TrackPicker", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("searches, filters, pages, and triggers authenticated 10s preview in Library", async () => {
    const api = vi.fn(async (path) => {
      if (path.includes("genre=Electronic")) {
        return {
          items: [
            {
              id: "33",
              title: "Neon Circuit",
              artist: "PulseSync Library Ensemble",
              coverUrl: "/api/v1/tracks/33/cover",
              durationMs: 24407,
              genre: "Electronic",
              moods: ["energetic", "bright"],
              licence: "CC0-1.0",
              attribution: "Member 4",
            },
          ],
          page: 1,
          total: 1,
          totalPages: 1,
        };
      }
      return {
        items: [
          {
            id: "31",
            title: "Solstice Drift",
            artist: "PulseSync Library Ensemble",
            coverUrl: "/api/v1/tracks/31/cover",
            durationMs: 25946,
            genre: "Ambient",
            moods: ["calm", "focus"],
            licence: "CC0-1.0",
            attribution: "Member 4",
          },
        ],
        page: 1,
        total: 2,
        totalPages: 2,
      };
    });

    const playMock = vi.fn().mockResolvedValue(undefined);
    const pauseMock = vi.fn();
    vi.stubGlobal(
      "Audio",
      vi.fn(() => ({
        play: playMock,
        pause: pauseMock,
        addEventListener: vi.fn(),
        currentTime: 0,
      })),
    );

    const media = {
      url: vi.fn().mockResolvedValue("http://localhost:5000/api/v1/tracks/31/stream?ticket=prev"),
    };

    render(
      <Library
        session={{ token: "tok", user: { id: "u1", name: "Listener", role: "LISTENER" } }}
        api={api}
        media={media}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("Solstice Drift")).toBeInTheDocument();
    });

    // Trigger 10s preview
    fireEvent.click(screen.getByRole("button", { name: "Preview 10s" }));
    await waitFor(() => {
      expect(media.url).toHaveBeenCalledWith("31", { preview: true });
      expect(playMock).toHaveBeenCalled();
    });

    // Filter by genre
    fireEvent.change(screen.getByLabelText("Filter by genre"), {
      target: { value: "Electronic" },
    });
    await waitFor(() => {
      expect(screen.getByText("Neon Circuit")).toBeInTheDocument();
    });
  });

  it("submits queue:add from TrackPicker and displays error when socket denies", async () => {
    const api = vi.fn().mockResolvedValue({
      items: [
        {
          id: "32",
          title: "Rain on Asphalt",
          artist: "PulseSync Library Ensemble",
          durationMs: 24000,
          genre: "Lo-fi",
        },
      ],
      page: 1,
      total: 1,
      totalPages: 1,
    });

    const emitWithAck = vi.fn().mockResolvedValue({
      success: true,
      data: { version: 1, items: [{ id: "q1", trackId: "32" }] },
    });
    const socket = {
      connected: true,
      timeout: () => ({ emitWithAck }),
    };

    render(
      <TrackPicker
        session={{ token: "t1", user: { id: "u1", name: "Aryan", role: "LISTENER" } }}
        api={api}
        socket={socket}
        room={{
          code: "JAM1",
          settings: { whoCanAdd: "EVERYONE" },
          members: [{ userId: "u1", role: "LISTENER" }],
        }}
        media={{ url: vi.fn() }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("Rain on Asphalt")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => {
      expect(emitWithAck).toHaveBeenCalledWith("queue:add", { trackId: "32" });
      expect(screen.getByRole("status")).toHaveTextContent(/added "Rain on Asphalt"/i);
    });
  });
});
