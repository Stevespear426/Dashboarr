import { View, Text } from "react-native";
import { Image } from "expo-image";
import { ChevronRight, Disc3, Plus } from "lucide-react-native";
import { Icon } from "@/components/ui/icon";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { useServiceImage } from "@/hooks/use-service-image";
import { albumTypeLabel, type LidarrAlbumSearchRow } from "@/lib/lidarr-album-search";

/**
 * One album lookup result in the Lidarr search's Albums mode. Library albums
 * show their state (monitored, files on disk) the way the artist rows show
 * "In library"; one that's monitored has nothing left to request, so it opens
 * the album page instead of the request sheet.
 */
export function LidarrAlbumSearchResultRow({
  row,
  onRequest,
  onOpenExisting,
}: {
  row: LidarrAlbumSearchRow;
  onRequest: () => void;
  onOpenExisting: (albumId: number) => void;
}) {
  const { result, library } = row;
  const cover = result.images.find((i) => i.coverType === "cover");
  const { src: coverUrl, onError: onCoverError } = useServiceImage(cover, "lidarr");

  const year = result.releaseDate ? new Date(result.releaseDate).getFullYear() : undefined;
  const metaLine = [
    result.artist?.artistName,
    year ? String(year) : undefined,
    albumTypeLabel(result),
  ]
    .filter(Boolean)
    .join(" · ");
  const opensExisting = library?.monitored === true;

  return (
    <Card
      className="flex-row gap-3"
      onPress={library?.monitored ? () => onOpenExisting(library.albumId) : onRequest}
    >
      {coverUrl ? (
        <Image
          source={{ uri: coverUrl }}
          className="w-16 h-16 rounded-lg bg-surface-light"
          contentFit="cover"
          cachePolicy="memory-disk"
          transition={200}
          recyclingKey={coverUrl}
          onError={onCoverError}
        />
      ) : (
        <View className="w-16 h-16 rounded-lg bg-surface-light items-center justify-center">
          <Icon icon={Disc3} size={20} color="#71717a" />
        </View>
      )}
      <View className="flex-1 justify-center">
        <Text className="text-zinc-200 text-sm font-medium" numberOfLines={1}>
          {result.title}
        </Text>
        {metaLine ? (
          <Text className="text-zinc-500 text-xs" numberOfLines={1}>
            {metaLine}
          </Text>
        ) : null}
        {library || row.existingArtistId !== undefined ? (
          <View className="flex-row flex-wrap items-center gap-1.5 mt-1">
            {library ? (
              <>
                <Badge
                  label={library.monitored ? "Monitored" : "Unmonitored"}
                  variant={library.monitored ? "info" : "default"}
                />
                {library.complete ? (
                  <Badge label="Downloaded" variant="success" />
                ) : library.hasFiles ? (
                  <Badge label="Partial" variant="warning" />
                ) : null}
              </>
            ) : (
              <Badge label="Artist in library" variant="default" />
            )}
          </View>
        ) : null}
      </View>
      <View className="self-center p-2">
        {opensExisting ? (
          <Icon icon={ChevronRight} size={20} color="#71717a" />
        ) : (
          <Icon icon={Plus} size={20} color="#3b82f6" />
        )}
      </View>
    </Card>
  );
}
