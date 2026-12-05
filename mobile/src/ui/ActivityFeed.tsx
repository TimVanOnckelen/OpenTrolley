import { FlatList, RefreshControl, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { describeActivity, relativeTime } from "../core/activity";
import { useActivity } from "../data/hooks";
import { useApp } from "../state/AppProvider";
import { AppText, Button, StateView } from "./components";

/** Cursor-paginated activity feed (household-wide, or for one list). */
export function ActivityFeed({ listId }: { listId: string | null }) {
  const { t, theme, locale } = useApp();
  const insets = useSafeAreaInsets();
  const feed = useActivity(listId);
  const events = feed.data?.pages.flatMap((p) => p.events) ?? [];

  if (feed.isPending) {
    return <StateView kind="loading" title={t("common.loading")} />;
  }
  if (feed.isError) {
    return (
      <StateView
        kind="error"
        title={t("activity.error")}
        body={t("error.serverText")}
        actionLabel={t("common.retry")}
        onAction={() => void feed.refetch()}
      />
    );
  }
  return (
    <FlatList
      data={events}
      keyExtractor={(e) => e.id}
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={{
        padding: theme.spacing.md,
        paddingLeft: Math.max(insets.left, theme.spacing.md),
        paddingRight: Math.max(insets.right, theme.spacing.md),
        paddingBottom: Math.max(insets.bottom, theme.spacing.md),
        gap: theme.spacing.sm,
        flexGrow: 1,
      }}
      refreshControl={
        <RefreshControl
          refreshing={feed.isRefetching && !feed.isFetchingNextPage}
          onRefresh={() => void feed.refetch()}
        />
      }
      onEndReachedThreshold={0.5}
      onEndReached={() => {
        if (feed.hasNextPage && !feed.isFetchingNextPage)
          void feed.fetchNextPage();
      }}
      ListEmptyComponent={
        <StateView
          kind="empty"
          title={t("activity.empty")}
          body={t("activity.emptyText")}
        />
      }
      ListFooterComponent={
        feed.hasNextPage ? (
          <Button
            label={t("common.loadMore")}
            variant="secondary"
            loading={feed.isFetchingNextPage}
            onPress={() => void feed.fetchNextPage()}
          />
        ) : undefined
      }
      renderItem={({ item: event }) => {
        const sentence = describeActivity(event, t, locale);
        const when = relativeTime(event.createdAt, locale);
        return (
          <View
            accessible
            accessibilityLabel={`${sentence}. ${when}`}
            style={{
              backgroundColor: theme.colors.surface,
              borderRadius: theme.radius.md,
              padding: theme.spacing.md,
              gap: 2,
            }}
          >
            <AppText>{sentence}</AppText>
            <AppText muted size={13}>
              {when}
            </AppText>
          </View>
        );
      }}
    />
  );
}
