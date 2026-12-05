import { useLocalSearchParams } from "expo-router";

import { ActivityFeed } from "../../../src/ui/ActivityFeed";
import { RequireData } from "../../../src/ui/RequireData";

/** Activity of one list. */
export default function ListActivityScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <RequireData>
      <ActivityFeed listId={id ?? null} />
    </RequireData>
  );
}
