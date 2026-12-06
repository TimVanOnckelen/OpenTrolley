import type { SidebarsConfig } from "@docusaurus/plugin-content-docs";

const sidebars: SidebarsConfig = {
  developersSidebar: [
    "index",
    "architecture",
    "local-development",
    "repository-conventions",
    {
      type: "category",
      label: "Contracts",
      collapsible: true,
      collapsed: false,
      items: ["api", "sync-protocol", "backup-format"],
    },
    {
      type: "category",
      label: "Clients",
      collapsible: true,
      collapsed: false,
      items: ["mobile", "design-style-guide"],
    },
    {
      type: "category",
      label: "Contributing",
      collapsible: true,
      collapsed: false,
      items: [
        "catalog",
        "testing",
        "accessibility",
        "performance",
        "releasing",
      ],
    },
  ],
};

export default sidebars;
