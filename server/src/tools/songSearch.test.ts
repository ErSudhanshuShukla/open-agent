import { describe, it, expect, vi, afterEach } from "vitest";
import songSearchTool  from "./songSearch.js";

describe("song_search", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("should return matching songs", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          resultCount: 1,
          results: [
            {
              trackName: "Kesariya",
              artistName: "Arijit Singh",
              collectionName: "Brahmastra",
              releaseDate: "2022-07-17T00:00:00Z",
              trackTimeMillis: 268000,
              trackViewUrl: "https://music.apple.com/test",
            },
          ],
        }),
      })
    );

    const result = await songSearchTool.invoke({
      query: "Kesariya",
      limit: 3,
    });

    expect(result).toContain("Kesariya");
    expect(result).toContain("Arijit Singh");
    expect(result).toContain("Brahmastra");
    expect(result).toContain("2022");
    expect(result).toContain("4:28");
  });

  it("should handle missing fields", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          resultCount: 1,
          results: [{ trackName: "Kesariya" }],
        }),
      })
    );

    const result = await songSearchTool.invoke({
      query: "Kesariya",
      limit: 3,
    });

    expect(result).toContain("Kesariya");
    expect(result).not.toContain("undefined");
  });

  it("should throw when no songs are found", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          resultCount: 0,
          results: [],
        }),
      })
    );

    await expect(
      songSearchTool.invoke({
        query: "Unknown Song",
        limit: 3,
      })
    ).rejects.toThrow(
      'No songs found for "Unknown Song".'
    );
  });

  it.each([403, 429])(
    "should handle rate limit status %i",
    async (status) => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue({
          ok: false,
          status,
        })
      );

      await expect(
        songSearchTool.invoke({
          query: "Kesariya",
          limit: 3,
        })
      ).rejects.toThrow(/too many requests/i);
    }
  );
});
