import { useState } from "react";
import { View, Text } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Mic2 } from "lucide-react-native";
import { ScreenWrapper } from "@/components/common/screen-wrapper";
import { BackHeader } from "@/components/common/back-header";
import { ErrorBanner } from "@/components/common/error-banner";
import { TextInput } from "@/components/ui/text-input";
import { EmptyState } from "@/components/ui/empty-state";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { AddArtistSheet } from "@/components/lidarr/add-artist-sheet";
import { RequestAlbumSheet } from "@/components/lidarr/request-album-sheet";
import { ArrLibraryRow } from "@/components/search/arr-library-row";
import { LidarrSearchRow } from "@/components/search/lidarr-search-row";
import { LidarrAlbumSearchResultRow } from "@/components/search/lidarr-album-search-row";
import { useLidarrAlbumSearchRows, useLidarrSearchRows } from "@/hooks/use-arr-search-rows";
import type { LidarrAlbumSearchRow } from "@/lib/lidarr-album-search";
import type { LidarrArtistSearchResult } from "@/lib/types";

type SearchMode = "artists" | "albums";

const MODE_OPTIONS = [
  { value: "artists", label: "Artists" },
  { value: "albums", label: "Albums" },
] as const;

export default function ArtistSearchScreen() {
  const { q } = useLocalSearchParams<{ q?: string }>();
  const [query, setQuery] = useState(q ?? "");
  const [mode, setMode] = useState<SearchMode>("artists");

  return (
    <ScreenWrapper>
      <BackHeader title={mode === "albums" ? "Search Albums" : "Search Artists"} />

      <SegmentedControl options={MODE_OPTIONS} value={mode} onChange={setMode} className="mb-3" />

      <TextInput
        placeholder={mode === "albums" ? "Search for an album..." : "Search for an artist..."}
        value={query}
        onChangeText={setQuery}
        autoFocus
        containerClassName="mb-4"
      />

      {mode === "albums" ? <AlbumResults query={query} /> : <ArtistResults query={query} />}
    </ScreenWrapper>
  );
}

function ArtistResults({ query }: { query: string }) {
  const router = useRouter();
  // Artists already in Lidarr match locally and render on the keystroke; only the
  // MusicBrainz lookup underneath waits on the network (#304).
  const { rows, isLoading, isError, error } = useLidarrSearchRows(query);
  const [advancedTarget, setAdvancedTarget] = useState<LidarrArtistSearchResult | null>(
    null,
  );

  return (
    <>
      {isLoading && <Text className="text-zinc-500 mb-3">Searching...</Text>}

      {/* The lookup can fail while library matches still render, so the failure
          needs to be visible rather than read as "no results". */}
      {isError && (
        <ErrorBanner error={error} title="Couldn't search Lidarr" className="mb-4" />
      )}

      {!isLoading && !isError && rows.length === 0 && query.trim().length >= 2 && (
        <EmptyState title="No results" message={`No artists found for "${query}"`} />
      )}

      {rows.length > 0 && (
        <View className="gap-3">
          {rows.map((row) =>
            row.kind === "library" ? (
              <ArrLibraryRow
                key={row.key}
                serviceId="lidarr"
                fallbackIcon={Mic2}
                display={row.display}
                onOpen={() => router.push(`/artist/${row.id}`)}
              />
            ) : (
              <LidarrSearchRow
                key={row.key}
                result={row.result}
                existingArtistId={row.existingId}
                onAdvanced={() => setAdvancedTarget(row.result)}
                onOpenExisting={() =>
                  row.existingId !== undefined && router.push(`/artist/${row.existingId}`)
                }
              />
            ),
          )}
        </View>
      )}

      <AddArtistSheet
        result={advancedTarget}
        visible={advancedTarget !== null}
        onClose={() => setAdvancedTarget(null)}
      />
    </>
  );
}

function AlbumResults({ query }: { query: string }) {
  const router = useRouter();
  const { rows, isLoading, isError, error } = useLidarrAlbumSearchRows(query);
  const [requestTarget, setRequestTarget] = useState<LidarrAlbumSearchRow | null>(null);

  return (
    <>
      {isLoading && <Text className="text-zinc-500 mb-3">Searching...</Text>}

      {isError && (
        <ErrorBanner error={error} title="Couldn't search Lidarr" className="mb-4" />
      )}

      {!isLoading && !isError && rows.length === 0 && query.trim().length >= 2 && (
        <EmptyState title="No results" message={`No albums found for "${query}"`} />
      )}

      {rows.length > 0 && (
        <View className="gap-3">
          {rows.map((row) => (
            <LidarrAlbumSearchResultRow
              key={row.key}
              row={row}
              onRequest={() => setRequestTarget(row)}
              onOpenExisting={(albumId) => router.push(`/album/${albumId}`)}
            />
          ))}
        </View>
      )}

      <RequestAlbumSheet
        row={requestTarget}
        visible={requestTarget !== null}
        onClose={() => setRequestTarget(null)}
      />
    </>
  );
}
