import { useState } from "react";
import { Disc3 } from "lucide-react-native";
import { Select } from "@/components/ui/select";
import { Toggle } from "@/components/ui/toggle";
import { toast, toastError } from "@/components/ui/toast";
import { AddMediaSheet } from "@/components/common/add-media-sheet";
import { ConfirmModal } from "@/components/common/confirm-modal";
import { useTargetInstance } from "@/hooks/use-instance-target";
import {
  useLidarrMetadataProfiles,
  useLidarrQualityProfiles,
  useLidarrRootFolders,
  useLidarrTags,
  useRequestAlbum,
} from "@/hooks/use-lidarr";
import { albumTypeLabel, type LidarrAlbumSearchRow } from "@/lib/lidarr-album-search";
import {
  LidarrAlbumNotFoundError,
  type RequestAlbumResult,
} from "@/services/lidarr-api";
import type { LidarrAlbumSearchResult } from "@/lib/types";

interface RequestAlbumSheetProps {
  row: LidarrAlbumSearchRow | null;
  visible: boolean;
  onClose: () => void;
}

/**
 * Confirm step for "Request album" from the Albums search. An artist that
 * isn't in Lidarr yet gets the full add sheet (profiles + root folder, used to
 * add the artist with only this album monitored); one that is already in the
 * library only needs a yes, since its settings are already decided.
 */
export function RequestAlbumSheet({ row, visible, onClose }: RequestAlbumSheetProps) {
  if (!row) return null;
  return row.existingArtistId !== undefined ? (
    <ExistingArtistConfirm
      result={row.result}
      artistId={row.existingArtistId}
      visible={visible}
      onClose={onClose}
    />
  ) : (
    <NewArtistSheet result={row.result} visible={visible} onClose={onClose} />
  );
}

function successMessage(result: LidarrAlbumSearchResult, outcome: RequestAlbumResult): string {
  if (outcome.artistAdded) {
    return outcome.searched
      ? `Added ${result.artist.artistName}, searching for ${result.title}`
      : `Added ${result.artist.artistName} with only ${result.title} monitored`;
  }
  return outcome.searched
    ? `${result.title} monitored, searching`
    : `${result.title} monitored`;
}

function useRequestHandlers(result: LidarrAlbumSearchResult) {
  return {
    onSuccess: (outcome: RequestAlbumResult) => toast(successMessage(result, outcome)),
    onError: (err: unknown) => {
      // Not a failure of the request itself, so no server message to dig out.
      if (err instanceof LidarrAlbumNotFoundError) toast(err.message, "info");
      else toastError("Failed to request album", err);
    },
  };
}

function NewArtistSheet({
  result,
  visible,
  onClose,
}: {
  result: LidarrAlbumSearchResult;
  visible: boolean;
  onClose: () => void;
}) {
  const { data: profiles } = useLidarrQualityProfiles();
  const { data: metadataProfiles } = useLidarrMetadataProfiles();
  const { data: folders } = useLidarrRootFolders();
  const { data: tags, isError: tagsError } = useLidarrTags();
  const requestAlbum = useRequestAlbum();
  const handlers = useRequestHandlers(result);

  // Same metadata-profile default resolution as AddArtistSheet.
  const [metadataProfileId, setMetadataProfileId] = useState<number | undefined>();
  const inst = useTargetInstance("lidarr");
  const storedMetadataProfileId = inst?.defaultMetadataProfileId;
  const defaultMetadataProfileId =
    storedMetadataProfileId != null &&
    metadataProfiles?.some((p) => p.id === storedMetadataProfileId)
      ? storedMetadataProfileId
      : metadataProfiles?.[0]?.id;
  const effectiveMetadataProfileId = metadataProfileId ?? defaultMetadataProfileId;

  const year = result.releaseDate ? new Date(result.releaseDate).getFullYear() : undefined;

  return (
    <AddMediaSheet
      visible={visible}
      onClose={onClose}
      result={{ title: result.title, overview: result.overview, images: result.images }}
      serviceId="lidarr"
      sheetTitle="Request Album"
      submitLabel="Request Album"
      metaLine={
        [result.artist.artistName, year ? String(year) : undefined, albumTypeLabel(result)]
          .filter(Boolean)
          .join(" · ") || undefined
      }
      artworkCoverType="cover"
      placeholderIcon={Disc3}
      profiles={profiles}
      folders={folders}
      tags={tags ?? (tagsError ? [] : undefined)}
      isSubmitting={requestAlbum.isPending}
      searchToggleLabel="Search for This Album Now"
      searchToggleDescription="Adds the artist with only this album monitored, then searches for it"
      searchOnAddDefault
      onSubmit={({ qualityProfileId, rootFolderPath, selectedTags, searchOnAdd }) => {
        if (!effectiveMetadataProfileId) return;
        requestAlbum.mutate(
          {
            album: result,
            qualityProfileId,
            metadataProfileId: effectiveMetadataProfileId,
            rootFolderPath,
            tags: selectedTags,
            searchNow: searchOnAdd,
          },
          {
            onSuccess: (outcome) => {
              handlers.onSuccess(outcome);
              onClose();
            },
            onError: (err) => {
              handlers.onError(err);
              // The artist is in the library now; retrying would add it twice.
              if (err instanceof LidarrAlbumNotFoundError && err.artistAdded) onClose();
            },
          },
        );
      }}
    >
      <Select
        label="Metadata Profile"
        value={effectiveMetadataProfileId}
        options={metadataProfiles?.map((p) => ({ value: p.id, label: p.name })) ?? []}
        onChange={setMetadataProfileId}
        placeholder="Select metadata profile"
        containerClassName="mb-4"
      />
    </AddMediaSheet>
  );
}

function ExistingArtistConfirm({
  result,
  artistId,
  visible,
  onClose,
}: {
  result: LidarrAlbumSearchResult;
  artistId: number;
  visible: boolean;
  onClose: () => void;
}) {
  const [searchNow, setSearchNow] = useState(true);
  const requestAlbum = useRequestAlbum();
  const handlers = useRequestHandlers(result);

  return (
    <ConfirmModal
      visible={visible}
      icon={Disc3}
      title="Request Album"
      message={
        <Toggle
          label="Search for This Album Now"
          description={
            `Monitors ${result.title}. ` +
            `${result.artist.artistName}'s other albums are left as they are.`
          }
          value={searchNow}
          onValueChange={setSearchNow}
        />
      }
      confirmLabel="Request Album"
      onCancel={onClose}
      onConfirm={() => {
        onClose();
        // mutateAsync, not mutate's callbacks: closing unmounts this component,
        // and TanStack drops per-call callbacks of an unmounted observer.
        requestAlbum
          .mutateAsync({ album: result, existingArtistId: artistId, searchNow })
          .then(handlers.onSuccess, handlers.onError);
      }}
    />
  );
}
