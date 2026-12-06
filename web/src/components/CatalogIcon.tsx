import { iconSvg } from "../lib/items.js";

/** Renders an original catalog icon by key (trusted, validated bundle SVG); decorative. */
export function CatalogIcon({
  iconKey,
  size = 36,
}: {
  iconKey: string | null | undefined;
  size?: number;
}) {
  const svg = iconSvg(iconKey) ?? iconSvg("other");
  return (
    <span
      className="catalog-icon"
      aria-hidden="true"
      style={{ width: size, height: size }}
      dangerouslySetInnerHTML={svg ? { __html: svg } : undefined}
    />
  );
}
