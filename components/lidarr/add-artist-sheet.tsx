import { useState } from "react";
import { Mic2 } from "lucide-react-native";
import { Select } from "@/components/ui/select";
import { toast, toastError } from "@/components/ui/toast";
import { AddMediaSheet } from "@/components/common/add-media-sheet";
import { useTargetInstance } from "@/hooks/use-instance-target";
import {
  useAddArtist,
  useLidarrQualityProfiles,
  useLidarrMetadataProfiles,
  useLidarrRootFolders,
  useLidarrTags,
} from "@/hooks/use-lidarr";
import type {
  LidarrMonitorOption,
  LidarrNewItemMonitorOption,
} from "@/services/lidarr-api";
import type { LidarrArtistSearchResult } from "@/lib/types";

interface AddArtistSheetProps {
  result: LidarrArtistSearchResult | null;
  visible: boolean;
  onClose: () => void;
}

// "None" leads: adding an artist shouldn't queue their whole discography
// unless asked to. The artist itself is still added monitored (as Lidarr's own
// UI does), so albums monitored later from the artist page do download.
const MONITOR_OPTIONS: {
  value: LidarrMonitorOption;
  label: string;
  description: string;
}[] = [
  {
    value: "none",
    label: "None, I'll choose albums myself",
    description: "Monitor albums individually from the artist page",
  },
  { value: "latest", label: "Latest Album", description: "Only the most recent release" },
  { value: "future", label: "Future Releases Only", description: "Nothing released so far" },
  { value: "missing", label: "Missing Albums", description: "Albums without files" },
  { value: "existing", label: "Existing Albums", description: "Only albums already on disk" },
  { value: "all", label: "All Albums", description: "Every album" },
];

const NEW_ITEM_OPTIONS: {
  value: LidarrNewItemMonitorOption;
  label: string;
  description: string;
}[] = [
  { value: "none", label: "No", description: "New releases stay unmonitored" },
  { value: "all", label: "Yes", description: "Monitor every album Lidarr discovers later" },
];

export function AddArtistSheet({ result, visible, onClose }: AddArtistSheetProps) {
  const { data: profiles } = useLidarrQualityProfiles();
  const { data: metadataProfiles } = useLidarrMetadataProfiles();
  const { data: folders } = useLidarrRootFolders();
  const { data: tags, isError: tagsError } = useLidarrTags();
  const addArtist = useAddArtist();

  const [metadataProfileId, setMetadataProfileId] = useState<number | undefined>();
  const [monitor, setMonitor] = useState<LidarrMonitorOption>("none");
  const [monitorNewItems, setMonitorNewItems] =
    useState<LidarrNewItemMonitorOption>("none");

  // Mirror AddMediaSheet's default resolution for Lidarr's extra Metadata
  // Profile picker: the instance's stored default (Settings → Add Defaults),
  // falling back to first-in-list when unset or stale.
  const inst = useTargetInstance("lidarr");
  const storedMetadataProfileId = inst?.defaultMetadataProfileId;
  const defaultMetadataProfileId =
    storedMetadataProfileId != null &&
    metadataProfiles?.some((p) => p.id === storedMetadataProfileId)
      ? storedMetadataProfileId
      : metadataProfiles?.[0]?.id;
  const effectiveMetadataProfileId = metadataProfileId ?? defaultMetadataProfileId;

  return (
    <AddMediaSheet
      visible={visible}
      onClose={onClose}
      result={
        result
          ? {
              title: result.artistName,
              overview: result.overview,
              images: result.images,
            }
          : null
      }
      serviceId="lidarr"
      sheetTitle="Add Artist"
      submitLabel="Add Artist"
      metaLine={
        [result?.artistType, result?.disambiguation].filter(Boolean).join(" · ") ||
        undefined
      }
      placeholderIcon={Mic2}
      profiles={profiles}
      folders={folders}
      tags={tags ?? (tagsError ? [] : undefined)}
      isSubmitting={addArtist.isPending}
      searchToggleLabel="Search for Missing Albums Now"
      searchToggleDescription="Search for the monitored albums once the artist is added"
      searchOnAddDefault={false}
      // Nothing is monitored, so there would be nothing to search for.
      hideSearchToggle={monitor === "none"}
      onSubmit={({ qualityProfileId, rootFolderPath, selectedTags, searchOnAdd }) => {
        if (!result || !effectiveMetadataProfileId) return;
        addArtist.mutate(
          {
            foreignArtistId: result.foreignArtistId,
            artistName: result.artistName,
            qualityProfileId,
            metadataProfileId: effectiveMetadataProfileId,
            rootFolderPath,
            monitored: true,
            searchForMissingAlbums: searchOnAdd,
            monitor,
            monitorNewItems,
            tags: selectedTags,
          },
          {
            onSuccess: () => {
              toast(`${result.artistName} added to Lidarr`);
              onClose();
            },
            onError: (err) => toastError("Failed to add artist", err),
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

      <Select
        label="Monitor"
        value={monitor}
        options={MONITOR_OPTIONS}
        onChange={setMonitor}
        containerClassName="mb-4"
      />

      <Select
        label="Monitor New Releases"
        value={monitorNewItems}
        options={NEW_ITEM_OPTIONS}
        onChange={setMonitorNewItems}
        containerClassName="mb-4"
      />
    </AddMediaSheet>
  );
}
