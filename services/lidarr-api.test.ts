jest.mock("@/lib/http-client", () => ({
  serviceRequest: jest.fn(),
}));

import { serviceRequest } from "@/lib/http-client";
import {
  addArtist,
  getAlbumsByIds,
  LidarrAlbumNotFoundError,
  requestAlbum,
  searchAlbumLookup,
  waitForAlbum,
  type LidarrMonitorOption,
} from "@/services/lidarr-api";
import type { LidarrAlbum, LidarrAlbumSearchResult } from "@/lib/types";

const mockRequest = serviceRequest as jest.Mock;

type Call = [string, string, { method?: string; body?: string; params?: unknown }];

const calls = (): Call[] => mockRequest.mock.calls as Call[];
const bodyOf = (call: Call) => JSON.parse(call[2].body ?? "null");

const BASE_ARTIST = {
  foreignArtistId: "artist-mbid",
  artistName: "Artist",
  qualityProfileId: 1,
  metadataProfileId: 2,
  rootFolderPath: "/music",
};

const LOOKUP: LidarrAlbumSearchResult = {
  id: 0,
  title: "Album",
  foreignAlbumId: "album-mbid",
  albumType: "Album",
  images: [],
  artist: { id: 0, foreignArtistId: "artist-mbid", artistName: "Artist", images: [] },
};

const album = (over: Partial<LidarrAlbum> = {}): LidarrAlbum => ({
  id: 42,
  title: "Album",
  artistId: 7,
  foreignAlbumId: "album-mbid",
  monitored: true,
  albumType: "Album",
  images: [],
  ...over,
});

// Routes the mocked serviceRequest by method + path; `albumResponses` is the
// sequence GET /album?foreignAlbumId= returns, one per poll (last one repeats).
function routeRequests(albumResponses: LidarrAlbum[][]) {
  let poll = 0;
  mockRequest.mockImplementation((_svc: string, path: string, opts: { method?: string }) => {
    if (path === "/album" && !opts.method) {
      const res = albumResponses[Math.min(poll, albumResponses.length - 1)];
      poll += 1;
      return Promise.resolve(res);
    }
    return Promise.resolve(undefined);
  });
}

const noSleep = jest.fn(() => Promise.resolve());

beforeEach(() => {
  mockRequest.mockReset();
  mockRequest.mockResolvedValue(undefined);
  noSleep.mockClear();
});

describe("addArtist", () => {
  it("keeps the legacy payload when called without the new options", async () => {
    await addArtist(BASE_ARTIST);

    const body = bodyOf(calls()[0]);
    expect(body).toEqual({
      ...BASE_ARTIST,
      monitored: true,
      tags: [],
      addOptions: { monitor: "all", searchForMissingAlbums: true },
    });
    // Omitted, not "all": Lidarr's own default applies, exactly as before.
    expect(body).not.toHaveProperty("monitorNewItems");
  });

  it.each<LidarrMonitorOption>(["none", "latest", "future", "missing", "existing", "all"])(
    "sends addOptions.monitor = %s as given",
    async (monitor) => {
      await addArtist({
        ...BASE_ARTIST,
        monitor,
        searchForMissingAlbums: false,
        monitorNewItems: "none",
      });

      const body = bodyOf(calls()[0]);
      expect(body.addOptions).toEqual({ monitor, searchForMissingAlbums: false });
      expect(body.monitorNewItems).toBe("none");
      expect(body.monitored).toBe(true);
    },
  );

  it("passes albumsToMonitor through addOptions", async () => {
    await addArtist({ ...BASE_ARTIST, monitor: "none", albumsToMonitor: ["a", "b"] });

    expect(bodyOf(calls()[0]).addOptions).toEqual({
      monitor: "none",
      albumsToMonitor: ["a", "b"],
      searchForMissingAlbums: true,
    });
  });
});

describe("album lookup", () => {
  it("searches /album/lookup with the term", async () => {
    await searchAlbumLookup("ok computer", "inst-1");

    expect(mockRequest).toHaveBeenCalledWith("lidarr", "/album/lookup", {
      params: { term: "ok computer" },
      instanceId: "inst-1",
    });
  });

  it("fetches library albums with repeated albumIds params", async () => {
    await getAlbumsByIds([3, 9]);

    expect(mockRequest).toHaveBeenCalledWith("lidarr", "/album?albumIds=3&albumIds=9", {
      instanceId: undefined,
    });
  });
});

describe("waitForAlbum", () => {
  it("backs off until the album exists and is monitored", async () => {
    routeRequests([[], [album({ monitored: false })], [album()]]);

    const found = await waitForAlbum("album-mbid", { sleep: noSleep, initialDelayMs: 500 });

    expect(found?.id).toBe(42);
    expect(noSleep.mock.calls).toEqual([[500], [1000]]);
  });

  it("caps each wait at maxDelayMs", async () => {
    routeRequests([[], [], [], [], [album()]]);

    await waitForAlbum("album-mbid", {
      sleep: noSleep,
      initialDelayMs: 500,
      maxDelayMs: 1500,
      timeoutMs: 60_000,
    });

    expect(noSleep.mock.calls).toEqual([[500], [1000], [1500], [1500]]);
  });

  it("returns null when the album never appears within the timeout", async () => {
    routeRequests([[]]);

    const found = await waitForAlbum("album-mbid", {
      sleep: noSleep,
      initialDelayMs: 1000,
      maxDelayMs: 4000,
      timeoutMs: 5000,
    });

    expect(found).toBeNull();
    // 1000 + 2000 + 2000 (clipped to the remaining budget), then one last poll.
    expect(noSleep.mock.calls).toEqual([[1000], [2000], [2000]]);
    expect(calls().filter((c) => c[1] === "/album")).toHaveLength(4);
  });

  it("returns the last seen album when it exists but is still unmonitored", async () => {
    routeRequests([[album({ monitored: false })]]);

    const found = await waitForAlbum("album-mbid", { sleep: noSleep, timeoutMs: 1000 });

    expect(found).toMatchObject({ id: 42, monitored: false });
  });
});

describe("requestAlbum: artist not in Lidarr", () => {
  const opts = {
    qualityProfileId: 1,
    metadataProfileId: 2,
    rootFolderPath: "/music",
    tags: [5],
    wait: { sleep: noSleep },
  };

  it("adds the artist with only this album monitored and nothing new", async () => {
    routeRequests([[album()]]);

    await requestAlbum(LOOKUP, { ...opts, searchNow: true });

    const [post] = calls();
    expect(post[1]).toBe("/artist");
    expect(post[2].method).toBe("POST");
    expect(bodyOf(post)).toEqual({
      foreignArtistId: "artist-mbid",
      artistName: "Artist",
      qualityProfileId: 1,
      metadataProfileId: 2,
      rootFolderPath: "/music",
      monitored: true,
      monitorNewItems: "none",
      tags: [5],
      addOptions: {
        monitor: "none",
        albumsToMonitor: ["album-mbid"],
        searchForMissingAlbums: false,
      },
    });
  });

  it("waits for the album, then searches it", async () => {
    routeRequests([[], [album()]]);

    const result = await requestAlbum(LOOKUP, { ...opts, searchNow: true });

    expect(result).toEqual({ artistAdded: true, albumId: 42, searched: true });
    const search = calls().find((c) => c[1] === "/command");
    expect(bodyOf(search!)).toEqual({ name: "AlbumSearch", albumIds: [42] });
    // Lidarr already monitored it via albumsToMonitor.
    expect(calls().some((c) => c[1] === "/album/monitor")).toBe(false);
  });

  it("monitors the album itself when Lidarr's post-add step is late", async () => {
    routeRequests([[album({ monitored: false })]]);

    await requestAlbum(LOOKUP, {
      ...opts,
      searchNow: true,
      wait: { sleep: noSleep, timeoutMs: 1000 },
    });

    const paths = calls().map((c) => c[1]);
    expect(paths.indexOf("/album/monitor")).toBeLessThan(paths.indexOf("/command"));
    expect(bodyOf(calls().find((c) => c[1] === "/album/monitor")!)).toEqual({
      albumIds: [42],
      monitored: true,
    });
  });

  it("doesn't poll or search when search is off", async () => {
    const result = await requestAlbum(LOOKUP, { ...opts, searchNow: false });

    expect(result).toEqual({ artistAdded: true, albumId: null, searched: false });
    expect(calls().map((c) => c[1])).toEqual(["/artist"]);
  });

  it("reports a timeout after the artist was added", async () => {
    routeRequests([[]]);

    await expect(
      requestAlbum(LOOKUP, { ...opts, searchNow: true, wait: { sleep: noSleep, timeoutMs: 1000 } }),
    ).rejects.toMatchObject({ name: "LidarrAlbumNotFoundError", artistAdded: true });
    expect(calls().some((c) => c[1] === "/command")).toBe(false);
  });

  it("refuses to add without profiles and a root folder", async () => {
    await expect(requestAlbum(LOOKUP, { searchNow: true })).rejects.toThrow(/required/);
    expect(mockRequest).not.toHaveBeenCalled();
  });
});

describe("requestAlbum: artist already in Lidarr", () => {
  it("monitors only this album and searches it, leaving the artist alone", async () => {
    routeRequests([[album({ monitored: false })]]);

    const result = await requestAlbum(LOOKUP, { existingArtistId: 7, searchNow: true });

    expect(result).toEqual({ artistAdded: false, albumId: 42, searched: true });
    expect(calls().map((c) => [c[1], c[2].method])).toEqual([
      ["/album", undefined],
      ["/album/monitor", "PUT"],
      ["/command", "POST"],
    ]);
    expect(calls()[0][2].params).toEqual({ foreignAlbumId: "album-mbid" });
    expect(bodyOf(calls()[1])).toEqual({ albumIds: [42], monitored: true });
    expect(bodyOf(calls()[2])).toEqual({ name: "AlbumSearch", albumIds: [42] });
  });

  it("skips the search when it's off", async () => {
    routeRequests([[album({ monitored: false })]]);

    await requestAlbum(LOOKUP, { existingArtistId: 7, searchNow: false });

    expect(calls().map((c) => c[1])).toEqual(["/album", "/album/monitor"]);
  });

  it("fails clearly when Lidarr doesn't have the album", async () => {
    routeRequests([[]]);

    const err = await requestAlbum(LOOKUP, { existingArtistId: 7, searchNow: true }).catch(
      (e: unknown) => e,
    );

    expect(err).toBeInstanceOf(LidarrAlbumNotFoundError);
    expect((err as LidarrAlbumNotFoundError).artistAdded).toBe(false);
    expect(calls().map((c) => c[1])).toEqual(["/album"]);
  });
});
