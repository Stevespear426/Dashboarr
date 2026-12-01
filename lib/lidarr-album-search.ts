import type { LidarrAlbum, LidarrAlbumSearchResult } from "@/lib/types";

// Rows for the Albums mode of the Lidarr search screen. Same idea as the artist
// rows (#304, hooks/use-arr-search-rows.ts): what you already have ranks first.
// The album lookup already resolves library hits to the local record (id > 0),
// so there is no separate library index to match against; the only extra data
// is statistics for those hits, which the lookup leaves out.

export interface LidarrAlbumLibraryState {
  albumId: number;
  artistId: number;
  monitored: boolean;
  /** At least one track on disk. */
  hasFiles: boolean;
  /** Every track on disk. */
  complete: boolean;
}

export interface LidarrAlbumSearchRow {
  key: string;
  result: LidarrAlbumSearchResult;
  /** Set when the album itself is in the library. */
  library?: LidarrAlbumLibraryState;
  /** Set when the album's artist is in the library (album or not). */
  existingArtistId?: number;
}

/** Library album ids in a lookup response, for the statistics follow-up. Pure. */
export function libraryAlbumIds(results: readonly LidarrAlbumSearchResult[] | undefined): number[] {
  const ids = new Set<number>();
  for (const r of results ?? []) if (r.id && r.id > 0) ids.add(r.id);
  return [...ids];
}

/**
 * Lookup results → rows, library albums first, original order otherwise.
 * `libraryAlbums` (from GET /album?albumIds=) refines the lookup's state with
 * statistics and a fresher `monitored`; `artistIdByForeignId` is the library
 * artist list, a fallback for when the lookup's nested artist has no id. Pure.
 */
export function buildAlbumSearchRows(
  results: readonly LidarrAlbumSearchResult[] | undefined,
  libraryAlbums: readonly LidarrAlbum[] | undefined,
  artistIdByForeignId: ReadonlyMap<string, number>,
): LidarrAlbumSearchRow[] {
  const byId = new Map((libraryAlbums ?? []).map((a) => [a.id, a]));
  const inLibrary: LidarrAlbumSearchRow[] = [];
  const rest: LidarrAlbumSearchRow[] = [];
  const seen = new Set<string>();

  for (const result of results ?? []) {
    if (seen.has(result.foreignAlbumId)) continue;
    seen.add(result.foreignAlbumId);

    const lookupArtistId = result.artist?.id && result.artist.id > 0 ? result.artist.id : undefined;
    const existingArtistId =
      lookupArtistId ?? artistIdByForeignId.get(result.artist?.foreignArtistId);

    let library: LidarrAlbumLibraryState | undefined;
    if (result.id && result.id > 0) {
      const local = byId.get(result.id);
      const stats = local?.statistics;
      library = {
        albumId: result.id,
        artistId: local?.artistId ?? result.artistId ?? existingArtistId ?? 0,
        monitored: local?.monitored ?? result.monitored ?? false,
        hasFiles: (stats?.trackFileCount ?? 0) > 0,
        complete:
          !!stats && stats.trackCount > 0 && stats.trackFileCount >= stats.trackCount,
      };
    }

    const row: LidarrAlbumSearchRow = {
      key: `album:${result.foreignAlbumId}`,
      result,
      library,
      existingArtistId: library?.artistId || existingArtistId,
    };
    (library ? inLibrary : rest).push(row);
  }

  return [...inLibrary, ...rest];
}

/** "Album" / "EP" / "Single", plus any secondary type ("Live", "Compilation"). Pure. */
export function albumTypeLabel(
  result: Pick<LidarrAlbumSearchResult, "albumType" | "secondaryTypes">,
): string | undefined {
  const parts = [result.albumType, ...(result.secondaryTypes ?? [])].filter(
    (p): p is string => !!p,
  );
  return parts.length ? parts.join(" · ") : undefined;
}
