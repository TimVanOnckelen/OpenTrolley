import { useState, type DragEvent } from "react";

/** Native drag-and-drop reordering; keyboard users use the explicit move buttons instead. */
export function useDragReorder(
  enabled: boolean,
  onDrop: (draggedId: string, targetId: string) => void,
) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const reset = () => {
    setDragId(null);
    setOverId(null);
  };

  return (id: string) => {
    if (!enabled) return {};
    return {
      draggable: true,
      onDragStart: (e: DragEvent) => {
        setDragId(id);
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", id);
      },
      onDragOver: (e: DragEvent) => {
        if (dragId === null) return;
        e.preventDefault();
        setOverId(id);
      },
      onDrop: (e: DragEvent) => {
        e.preventDefault();
        if (dragId !== null && dragId !== id) onDrop(dragId, id);
        reset();
      },
      onDragEnd: reset,
      "data-dragging": dragId === id ? "true" : undefined,
      "data-over": overId === id && dragId !== id ? "true" : undefined,
    };
  };
}

/** Where a dragged row lands relative to the target, given their order in a sibling list. */
export function placementFor(
  ids: readonly string[],
  draggedId: string,
  targetId: string,
): { beforeId: string } | { afterId: string } | null {
  const from = ids.indexOf(draggedId);
  const to = ids.indexOf(targetId);
  if (from < 0 || to < 0 || from === to) return null;
  return from < to ? { afterId: targetId } : { beforeId: targetId };
}

/** Neighbour-based placement for the keyboard up/down buttons. */
export function stepPlacement(
  ids: readonly string[],
  id: string,
  direction: -1 | 1,
): { beforeId: string } | { afterId: string } | null {
  const i = ids.indexOf(id);
  const neighbour = ids[i + direction];
  if (i < 0 || neighbour === undefined) return null;
  return direction < 0 ? { beforeId: neighbour } : { afterId: neighbour };
}
