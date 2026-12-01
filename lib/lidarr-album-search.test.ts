import {
  albumTypeLabel,
  buildAlbumSearchRows,
  libraryAlbumIds,
} from "@/lib/lidarr-album-search";
import type { LidarrAlbum, LidarrAlbumSearchResult } from "@/lib/types";

const result = (
  foreignAlbumId: string,
  over: Partial<LidarrAlbumSearchResult> = {},
): LidarrAlbumSearchResult => ({
  id: 0,
  title: foreignAlbumId,
  foreignAlbumId,
  images: [],
  artist: { id: 0, foreignArtistId: "artist-a", artistName: "A", images: [] },
  ...over,
});

const libraryAlbum = (id: number, over: Partial<LidarrAlbum> = {}): LidarrAlbum => ({
  id,
  title: String(id),
  artistId: 7,
  foreignAlbumId: `lib-${id}`,
  monitored: true,
  albumType: "Album",
  images: [],
  ...over,
});

describe("buildAlbumSearchRows", () => {
  it("ranks library albums first and keeps lookup order otherwise", () => {
    const rows = buildAlbumSearchRows(
      [result("new-1"), result("lib", { id: 5, artistId: 7 }), result("new-2")],
      undefined,
      new Map(),
    );

    expect(rows.map((r) => r.result.foreignAlbumId)).toEqual(["lib", "new-1", "new-2"]);
  });

  it("drops duplicate release groups", () => {
    const rows = buildAlbumSearchRows([result("x"), result("x")], undefined, new Map());

    expect(rows).toHaveLength(1);
  });

  it("reads monitored and file state from the library albums", () => {
    const rows = buildAlbumSearchRows(
      [
        result("full", { id: 1, monitored: false }),
        result("partial", { id: 2 }),
        result("empty", { id: 3 }),
      ],
      [
        libraryAlbum(1, {
          monitored: true,
          statistics: { trackFileCount: 10, trackCount: 10, totalTrackCount: 10, sizeOnDisk: 1 },
        }),
        libraryAlbum(2, {
          monitored: false,
          statistics: { trackFileCount: 3, trackCount: 10, totalTrackCount: 10, sizeOnDisk: 1 },
        }),
      ],
      new Map(),
    );

    expect(rows.map((r) => r.library)).toEqual([
      { albumId: 1, artistId: 7, monitored: true, hasFiles: true, complete: true },
      { albumId: 2, artistId: 7, monitored: false, hasFiles: true, complete: false },
      // No statistics yet: falls back to the lookup's own state.
      { albumId: 3, artistId: 0, monitored: false, hasFiles: false, complete: false },
    ]);
  });

  it("finds the library artist from the lookup or the artist list", () => {
    const rows = buildAlbumSearchRows(
      [
        result("via-lookup", {
          artist: { id: 9, foreignArtistId: "artist-b", artistName: "B", images: [] },
        }),
        result("via-list"),
        result("unknown", {
          artist: { id: 0, foreignArtistId: "artist-z", artistName: "Z", images: [] },
        }),
      ],
      undefined,
      new Map([["artist-a", 4]]),
    );

    expect(rows.map((r) => r.existingArtistId)).toEqual([9, 4, undefined]);
  });
});

describe("libraryAlbumIds", () => {
  it("collects the non-zero ids once", () => {
    expect(
      libraryAlbumIds([result("a", { id: 3 }), result("b"), result("c", { id: 3 })]),
    ).toEqual([3]);
  });
});

describe("albumTypeLabel", () => {
  it("joins primary and secondary types", () => {
    expect(albumTypeLabel({ albumType: "EP", secondaryTypes: ["Live"] })).toBe("EP · Live");
    expect(albumTypeLabel({ albumType: undefined })).toBeUndefined();
  });
});
