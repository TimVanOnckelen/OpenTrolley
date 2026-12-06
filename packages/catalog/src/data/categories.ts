import type { CatalogCategory } from "../types.js";

const c = (
  key: string,
  order: number,
  en: string,
  nl: string,
): CatalogCategory => ({
  key,
  order,
  label: { en, nl },
  iconKey: `category-${key}`,
});

export const categories: readonly CatalogCategory[] = [
  c("produce", 10, "Fruit & vegetables", "Groente & fruit"),
  c("bakery", 20, "Bakery", "Brood & bakkerij"),
  c("dairy-eggs", 30, "Dairy & eggs", "Zuivel & eieren"),
  c("meat-fish", 40, "Meat & fish", "Vlees & vis"),
  c("frozen", 50, "Frozen", "Diepvries"),
  c("pantry", 60, "Pantry", "Voorraadkast"),
  c("sauces-spices", 70, "Sauces & spices", "Sauzen & kruiden"),
  c("breakfast-spreads", 80, "Breakfast & spreads", "Ontbijt & beleg"),
  c("drinks", 90, "Drinks", "Dranken"),
  c("alcohol", 100, "Alcohol", "Alcohol"),
  c("snacks", 110, "Snacks & sweets", "Snacks & zoetigheid"),
  c("household", 120, "Household", "Huishouden"),
  c("personal-care", 130, "Personal care", "Verzorging"),
  c("baby", 140, "Baby", "Baby"),
  c("pets", 150, "Pets", "Huisdieren"),
  c("other", 900, "Other", "Overig"),
];
