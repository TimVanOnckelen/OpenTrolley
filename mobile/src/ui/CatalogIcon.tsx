import { memo } from "react";
import { View } from "react-native";
import { SvgXml } from "react-native-svg";

import { iconSvg } from "../core/items";

/**
 * Renders an original catalog icon (sanitised SVG from @opentrolley/catalog). Decorative: the
 * item name is always present as text, so the icon is hidden from screen readers.
 */
export const CatalogIcon = memo(function CatalogIcon({
  iconKey,
  size = 32,
}: {
  iconKey: string | null | undefined;
  size?: number;
}) {
  const xml = iconSvg(iconKey);
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size }}
    >
      {xml ? <SvgXml xml={xml} width={size} height={size} /> : null}
    </View>
  );
});
