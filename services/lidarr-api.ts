import { serviceRequest } from "@/lib/http-client";
import { isHttpUrl } from "@/lib/service-image-url";
import type {
  LidarrArtist,
  LidarrAlbum,
  LidarrTrack,
  LidarrQueue,
  LidarrWantedMissing,
  LidarrImage,
  LidarrArtistSearchResult,
  LidarrAlbumSearchResult,
  ArrQueueRemoveOptions,
  ArrDeleteOptions,
} from "@/lib/types";

// --- Image helpers ---
//
// Albums carry a "cover" image. This returns a bare URL for surfaces that
// can't resolve the local /MediaCover path (queue tiles), so only an http(s)
// remoteUrl counts: Lidarr reports a server disk path there when the metadata
// has no images (#511), and `url` is relative. Screens that can authenticate
// against the instance go through useServiceImage instead.

export function getLidarrAlbumCover(
  images: LidarrImage[] | undefined | null,
): string | null {
  if (!images?.length) return null;
  const cover = images.find((i) => i.coverType === "cover");
  return cover && isHttpUrl(cover.remoteUrl) ? cover.remoteUrl : null;
}

// Per-instance routing: every function takes an optional `instanceId` that
// scopes the request to a specific Lidarr instance. When omitted, the user's
// active Lidarr instance is used (legacy single-instance behavior).

// --- Artists ---

export function getArtists(instanceId?: string): Promise<LidarrArtist[]> {
  return serviceRequest<LidarrArtist[]>("lidarr", "/artist", { instanceId });
}

export function getArtist(id: number, instanceId?: string): Promise<LidarrArtist> {
  return serviceRequest<LidarrArtist>("lidarr", `/artist/${id}`, { instanceId });
}

// --- Albums ---

export function getAlbums(
  artistId: number,
  instanceId?: string,
): Promise<LidarrAlbum[]> {
  return serviceRequest<LidarrAlbum[]>("lidarr", "/album", {
    params: { artistId },
    instanceId,
  });
}

export function getAlbum(id: number, instanceId?: string): Promise<LidarrAlbum> {
  return serviceRequest<LidarrAlbum>("lidarr", `/album/${id}`, { instanceId });
}

// --- Tracks ---

export function getTracks(
  albumId: number,
  instanceId?: string,
): Promise<LidarrTrack[]> {
  return serviceRequest<LidarrTrack[]>("lidarr", "/track", {
    params: { albumId },
    instanceId,
  });
}

// --- Queue ---

// `includeUnknownArtistItems` matters for the queue-issues banner (#285): a
// grab whose artist was deleted from the library is exactly the kind that gets
// stuck, and Lidarr hides those by default. The page size is generous for the
// same reason — blocked items have no `timeleft` and sort last under the
// default sort, so a small page would clip them off.
export function getQueue(
  page = 1,
  pageSize = 100,
  instanceId?: string,
): Promise<LidarrQueue> {
  return serviceRequest<LidarrQueue>("lidarr", "/queue", {
    params: {
      page,
      pageSize,
      includeArtist: true,
      includeAlbum: true,
      includeUnknownArtistItems: true,
    },
    instanceId,
  });
}

/**
 * Removes a queue item. See ArrQueueRemoveOptions for what the flags do; the
 * defaults match Lidarr's own (`removeFromClient=true`, no blocklist).
 */
export function removeFromQueue(
  queueId: number,
  opts: ArrQueueRemoveOptions = {},
  instanceId?: string,
): Promise<void> {
  return serviceRequest<void>("lidarr", `/queue/${queueId}`, {
    method: "DELETE",
    params: {
      removeFromClient: opts.removeFromClient ?? true,
      blocklist: opts.blocklist ?? false,
      skipRedownload: opts.skipRedownload ?? false,
    },
    instanceId,
  });
}

// --- Wanted / Missing ---

export function getWantedMissing(
  page = 1,
  pageSize = 1,
  instanceId?: string,
): Promise<LidarrWantedMissing> {
  return serviceRequest<LidarrWantedMissing>("lidarr", "/wanted/missing", {
    params: {
      page,
      pageSize,
      sortKey: "releaseDate",
      sortDirection: "descending",
      includeArtist: true,
    },
    instanceId,
  });
}

// Walks every page of the wanted/missing list. getWantedMissing above is the
// cheap count-only call used for dashboard badges; this one fetches page 1 to
// learn the total, then pulls the remaining pages in parallel and concatenates
// them so the Wanted view shows the complete list, not a single page (mirrors
// Radarr's getAllWantedMissing — see issue #156).
export async function getAllWantedMissing(
  instanceId?: string,
): Promise<LidarrWantedMissing> {
  const pageSize = 100;
  const first = await getWantedMissing(1, pageSize, instanceId);
  const totalPages = Math.max(1, Math.ceil(first.totalRecords / pageSize));
  if (totalPages <= 1) return first;
  const rest = await Promise.all(
    Array.from({ length: totalPages - 1 }, (_, i) =>
      getWantedMissing(i + 2, pageSize, instanceId),
    ),
  );
  const records = rest.reduce(
    (acc, page) => acc.concat(page.records),
    [...first.records],
  );
  return { ...first, pageSize: records.length, records };
}

// --- Search (lookup for adding) ---

export function searchArtists(
  term: string,
  instanceId?: string,
): Promise<LidarrArtistSearchResult[]> {
  return serviceRequest<LidarrArtistSearchResult[]>("lidarr", "/artist/lookup", {
    params: { term },
    instanceId,
  });
}

// Album lookup (MusicBrainz via Lidarr's metadata server). See
// LidarrAlbumSearchResult for how library hits are marked.
export function searchAlbumLookup(
  term: string,
  instanceId?: string,
): Promise<LidarrAlbumSearchResult[]> {
  return serviceRequest<LidarrAlbumSearchResult[]>("lidarr", "/album/lookup", {
    params: { term },
    instanceId,
  });
}

// Library albums by MusicBrainz release-group id. Lidarr answers with an empty
// list (not a 404) when the album isn't in the library.
export function getAlbumsByForeignId(
  foreignAlbumId: string,
  instanceId?: string,
): Promise<LidarrAlbum[]> {
  return serviceRequest<LidarrAlbum[]>("lidarr", "/album", {
    params: { foreignAlbumId },
    instanceId,
  });
}

// Library albums by id, with statistics. Lidarr binds the repeated
// `albumIds=1&albumIds=2` form, which the scalar `params` map can't express, so
// the query goes on the path (buildUrl appends any params with `&`).
export function getAlbumsByIds(
  albumIds: number[],
  instanceId?: string,
): Promise<LidarrAlbum[]> {
  const query = albumIds.map((id) => `albumIds=${encodeURIComponent(id)}`).join("&");
  return serviceRequest<LidarrAlbum[]>("lidarr", `/album?${query}`, { instanceId });
}

// --- Add Artist ---

// Lidarr artist monitor strategy at add time (AddArtistOptions.Monitor), applied
// once the first refresh has created the album records. "all" monitors every
// album, "future"/"latest"/"first" scope to subsets, "none" monitors nothing.
export type LidarrMonitorOption =
  | "all"
  | "future"
  | "missing"
  | "existing"
  | "first"
  | "latest"
  | "none";

// Artist.MonitorNewItems: what happens to albums a later refresh discovers.
// "new" only monitors releases newer than the artist's latest known album.
export type LidarrNewItemMonitorOption = "all" | "none" | "new";

export function addArtist(
  artist: {
    foreignArtistId: string;
    artistName: string;
    qualityProfileId: number;
    metadataProfileId: number;
    rootFolderPath: string;
    monitored?: boolean;
    searchForMissingAlbums?: boolean;
    monitor?: LidarrMonitorOption;
    /** Omitted from the body when unset, so Lidarr keeps its own default ("all"). */
    monitorNewItems?: LidarrNewItemMonitorOption;
    /**
     * MusicBrainz album ids to monitor. When non-empty Lidarr monitors exactly
     * these and unmonitors the rest, regardless of `monitor`
     * (AlbumMonitoredService.SetAlbumMonitoredStatus).
     */
    albumsToMonitor?: string[];
    tags?: number[];
  },
  instanceId?: string,
): Promise<LidarrArtist> {
  return serviceRequest<LidarrArtist>("lidarr", "/artist", {
    method: "POST",
    body: JSON.stringify({
      foreignArtistId: artist.foreignArtistId,
      artistName: artist.artistName,
      qualityProfileId: artist.qualityProfileId,
      metadataProfileId: artist.metadataProfileId,
      rootFolderPath: artist.rootFolderPath,
      monitored: artist.monitored ?? true,
      ...(artist.monitorNewItems ? { monitorNewItems: artist.monitorNewItems } : {}),
      tags: artist.tags ?? [],
      addOptions: {
        monitor: artist.monitor ?? "all",
        ...(artist.albumsToMonitor?.length
          ? { albumsToMonitor: artist.albumsToMonitor }
          : {}),
        searchForMissingAlbums: artist.searchForMissingAlbums ?? true,
      },
    }),
    instanceId,
  });
}

// --- Request a single album ---
//
// "I want this one album" without pulling in the discography. Two paths:
//
//   - Artist not in Lidarr: add it monitored, with no album monitored except
//     this one (`albumsToMonitor`) and `monitorNewItems: "none"` so future
//     releases don't download either. Lidarr creates the album records on an
//     asynchronous refresh after the POST returns, so the search has to wait
//     for the album to show up (see waitForAlbum).
//   - Artist already in Lidarr: monitor just this album and search it. The
//     artist's other albums and its monitorNewItems are left alone.

export class LidarrAlbumNotFoundError extends Error {
  constructor(
    message: string,
    /** True when the artist was added before the album failed to turn up. */
    readonly artistAdded: boolean,
  ) {
    super(message);
    this.name = "LidarrAlbumNotFoundError";
  }
}

export interface WaitForAlbumOptions {
  /** Total time spent waiting between polls before giving up. */
  timeoutMs?: number;
  initialDelayMs?: number;
  maxDelayMs?: number;
  /** Injected in tests. */
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Polls GET /album?foreignAlbumId= with exponential backoff until the album
 * exists and is monitored, i.e. Lidarr has finished the post-add refresh and
 * applied `albumsToMonitor`. Resolves with the album as last seen (it may still
 * be unmonitored if the post-add step was slower than the timeout), or null if
 * it never appeared: usually the artist's metadata profile excludes this
 * release type, so Lidarr will never create it.
 *
 * The timeout counts the waits only, not request time, so tests stay
 * deterministic with an injected sleep.
 */
export async function waitForAlbum(
  foreignAlbumId: string,
  {
    timeoutMs = 30_000,
    initialDelayMs = 500,
    maxDelayMs = 4_000,
    sleep = defaultSleep,
  }: WaitForAlbumOptions = {},
  instanceId?: string,
): Promise<LidarrAlbum | null> {
  let waited = 0;
  let delay = initialDelayMs;
  let lastSeen: LidarrAlbum | null = null;
  for (;;) {
    const [album] = await getAlbumsByForeignId(foreignAlbumId, instanceId);
    if (album) {
      lastSeen = album;
      if (album.monitored) return album;
    }
    if (waited >= timeoutMs) return lastSeen;
    const step = Math.min(delay, timeoutMs - waited);
    await sleep(step);
    waited += step;
    delay = Math.min(delay * 2, maxDelayMs);
  }
}

export interface RequestAlbumOptions {
  /** The library artist's id, when the artist is already in Lidarr. */
  existingArtistId?: number;
  /** Used only when the artist has to be added. */
  qualityProfileId?: number;
  metadataProfileId?: number;
  rootFolderPath?: string;
  tags?: number[];
  /** Send AlbumSearch once the album is monitored. */
  searchNow: boolean;
  wait?: WaitForAlbumOptions;
}

export interface RequestAlbumResult {
  artistAdded: boolean;
  /** Null only when the artist was just added and searchNow was off. */
  albumId: number | null;
  searched: boolean;
}

export async function requestAlbum(
  album: LidarrAlbumSearchResult,
  opts: RequestAlbumOptions,
  instanceId?: string,
): Promise<RequestAlbumResult> {
  const { foreignAlbumId } = album;

  if (opts.existingArtistId === undefined) {
    if (
      opts.qualityProfileId === undefined ||
      opts.metadataProfileId === undefined ||
      !opts.rootFolderPath
    ) {
      throw new Error("A quality profile, metadata profile and root folder are required");
    }
    await addArtist(
      {
        foreignArtistId: album.artist.foreignArtistId,
        artistName: album.artist.artistName,
        qualityProfileId: opts.qualityProfileId,
        metadataProfileId: opts.metadataProfileId,
        rootFolderPath: opts.rootFolderPath,
        monitored: true,
        monitorNewItems: "none",
        monitor: "none",
        albumsToMonitor: [foreignAlbumId],
        searchForMissingAlbums: false,
        tags: opts.tags,
      },
      instanceId,
    );
    // albumsToMonitor is applied by Lidarr itself, so without a search there
    // is nothing left to wait for.
    if (!opts.searchNow) return { artistAdded: true, albumId: null, searched: false };

    const created = await waitForAlbum(foreignAlbumId, opts.wait, instanceId);
    if (!created) {
      throw new LidarrAlbumNotFoundError(
        `${album.artist.artistName} was added, but Lidarr hasn't created "${album.title}" yet. ` +
          "If it doesn't appear on the artist page, check that the metadata profile " +
          "includes this release type.",
        true,
      );
    }
    // Post-add step slower than the timeout: monitor it ourselves. Lidarr's
    // own pass sets the same flag when it lands, so the two can't disagree.
    if (!created.monitored) await toggleAlbumMonitored(created.id, true, instanceId);
    await searchAlbums([created.id], instanceId);
    return { artistAdded: true, albumId: created.id, searched: true };
  }

  const [existing] = await getAlbumsByForeignId(foreignAlbumId, instanceId);
  if (!existing) {
    throw new LidarrAlbumNotFoundError(
      `"${album.title}" isn't in Lidarr for ${album.artist.artistName}. ` +
        "The artist's metadata profile may exclude this release type.",
      false,
    );
  }
  if (!existing.monitored) await toggleAlbumMonitored(existing.id, true, instanceId);
  if (opts.searchNow) await searchAlbums([existing.id], instanceId);
  return { artistAdded: false, albumId: existing.id, searched: opts.searchNow };
}

// --- Delete Artist ---

// Lidarr spells the exclusion param `addImportListExclusion` like Sonarr
// (ArtistController `DeleteArtist`, read as a query param since at least
// v0.8), not Radarr's `addImportExclusion`. See ArrDeleteOptions.
export function deleteArtist(
  id: number,
  opts: ArrDeleteOptions = {},
  instanceId?: string,
): Promise<void> {
  return serviceRequest<void>("lidarr", `/artist/${id}`, {
    method: "DELETE",
    params: {
      deleteFiles: opts.deleteFiles ?? false,
      addImportListExclusion: opts.addExclusion ?? false,
    },
    instanceId,
  });
}

// --- Search Commands ---

// Auto-search every monitored album of an artist (Lidarr "Search Monitored").
export function searchArtist(artistId: number, instanceId?: string): Promise<void> {
  return serviceRequest<void>("lidarr", "/command", {
    method: "POST",
    body: JSON.stringify({ name: "ArtistSearch", artistId }),
    instanceId,
  });
}

// Auto-search specific albums.
export function searchAlbums(albumIds: number[], instanceId?: string): Promise<void> {
  return serviceRequest<void>("lidarr", "/command", {
    method: "POST",
    body: JSON.stringify({ name: "AlbumSearch", albumIds }),
    instanceId,
  });
}

// Searches every monitored missing album — the equivalent of Lidarr's Wanted ›
// Missing › "Search All" button (mirrors Radarr's searchAllMissingMovies).
export function searchAllMissingAlbums(instanceId?: string): Promise<void> {
  return serviceRequest<void>("lidarr", "/command", {
    method: "POST",
    body: JSON.stringify({ name: "MissingAlbumSearch" }),
    instanceId,
  });
}

// --- Toggle Monitored ---

// Artist monitoring goes through the bulk editor endpoint (same rationale as
// Radarr's /movie/editor — server-side derivation, no stale full body).
export function toggleArtistMonitored(
  artistId: number,
  monitored: boolean,
  instanceId?: string,
): Promise<void> {
  return serviceRequest<void>("lidarr", "/artist/editor", {
    method: "PUT",
    body: JSON.stringify({ artistIds: [artistId], monitored }),
    instanceId,
  });
}

// Album monitoring has its own dedicated bulk endpoint.
export function toggleAlbumMonitored(
  albumId: number,
  monitored: boolean,
  instanceId?: string,
): Promise<void> {
  return serviceRequest<void>("lidarr", "/album/monitor", {
    method: "PUT",
    body: JSON.stringify({ albumIds: [albumId], monitored }),
    instanceId,
  });
}

// --- Change Root Folder (via bulk editor endpoint) ---
//
// Same rationale as Radarr's changeMovieRootFolder: the editor endpoint derives
// the move destination from `rootFolderPath` server-side and rewrites `path`
// consistently. Send only ids + rootFolderPath + moveFiles. moveFiles:false
// changes the root without moving files; moveFiles:true also moves them.
export function changeArtistRootFolder(
  artistId: number,
  rootFolderPath: string,
  moveFiles: boolean,
  instanceId?: string,
): Promise<void> {
  return serviceRequest<void>("lidarr", "/artist/editor", {
    method: "PUT",
    body: JSON.stringify({ artistIds: [artistId], rootFolderPath, moveFiles }),
    instanceId,
  });
}

// --- Update Artist (full PUT) ---
//
// Lidarr expects the entire artist resource on PUT. Our `LidarrArtist` type is a
// subset, but because we always spread the cached GET result through, every
// runtime field is preserved. Used for quality/metadata profile changes.
export function updateArtist(
  artist: LidarrArtist,
  instanceId?: string,
): Promise<LidarrArtist> {
  return serviceRequest<LidarrArtist>("lidarr", `/artist/${artist.id}`, {
    method: "PUT",
    body: JSON.stringify(artist),
    instanceId,
  });
}

// --- Quality Profiles ---

export interface LidarrQualityProfile {
  id: number;
  name: string;
}

export function getQualityProfiles(
  instanceId?: string,
): Promise<LidarrQualityProfile[]> {
  return serviceRequest<LidarrQualityProfile[]>("lidarr", "/qualityprofile", {
    instanceId,
  });
}

// --- Metadata Profiles (Lidarr-specific: which release types to monitor) ---

export interface LidarrMetadataProfile {
  id: number;
  name: string;
}

export function getMetadataProfiles(
  instanceId?: string,
): Promise<LidarrMetadataProfile[]> {
  return serviceRequest<LidarrMetadataProfile[]>("lidarr", "/metadataprofile", {
    instanceId,
  });
}

// --- Root Folders ---

export interface LidarrRootFolder {
  id: number;
  path: string;
  freeSpace: number;
}

export function getRootFolders(instanceId?: string): Promise<LidarrRootFolder[]> {
  return serviceRequest<LidarrRootFolder[]>("lidarr", "/rootfolder", { instanceId });
}

// Tags live in services/arr-tags.ts — Radarr, Sonarr and Lidarr all
// serve an identical { id, label } list at /tag, so one fetcher covers all three.
