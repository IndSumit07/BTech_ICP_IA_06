import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { Admin } from "./Admin.jsx";

describe("Admin console", () => {
  it("submits global track upload and mounts M1 AdminModeration tab", async () => {
    const api = vi.fn(async (path, opts) => {
      if (path === "/admin/tracks" && opts?.method === "POST") {
        return { id: "trk-1", title: "Admin Anthem" };
      }
      if (path.startsWith("/admin/tracks")) {
        return { items: [{ id: "31", title: "Solstice Drift", artist: "Ensemble", genre: "Ambient", licence: "CC0", active: true }] };
      }
      if (path === "/admin/stats") {
        return { totalTracks: 20, activeTracks: 20, privateTracks: 0, genres: { Ambient: 4 } };
      }
      return {};
    });

    render(
      <Admin
        session={{ token: "adm", user: { id: "a1", name: "AdminUser", role: "ADMIN" } }}
        api={api}
        AdminModeration={() => <div>M1 Rooms & Users Moderation</div>}
      />,
    );

    fireEvent.change(screen.getByLabelText("Track title"), { target: { value: "Admin Anthem" } });
    fireEvent.change(screen.getByLabelText("Artist"), { target: { value: "PulseSync" } });
    fireEvent.change(screen.getByLabelText("Verified licence"), { target: { value: "CC0-1.0" } });
    const fileInput = screen.getByLabelText(/audio file/i);
    fireEvent.change(fileInput, {
      target: { files: [new File(["RIFF"], "anthem.wav", { type: "audio/wav" })] },
    });

    const submitBtn = screen.getByRole("button", { name: /publish global track/i });
    fireEvent.submit(submitBtn.closest("form"));

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(/published "Admin Anthem"/i);
    });

    fireEvent.click(screen.getByRole("tab", { name: "Rooms & Users" }));
    expect(screen.getByText("M1 Rooms & Users Moderation")).toBeInTheDocument();
  });
});
