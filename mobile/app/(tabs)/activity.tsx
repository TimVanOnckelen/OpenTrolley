import { ActivityFeed } from "../../src/ui/ActivityFeed";
import { RequireData } from "../../src/ui/RequireData";

/** Household-wide activity feed. */
export default function ActivityScreen() {
  return (
    <RequireData>
      <ActivityFeed listId={null} />
    </RequireData>
  );
}
