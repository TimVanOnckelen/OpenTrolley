import type { SidebarsConfig } from "@docusaurus/plugin-content-docs";

const sidebars: SidebarsConfig = {
  docsSidebar: [
    "intro",
    {
      type: "category",
      label: "User guide",
      collapsible: true,
      collapsed: false,
      items: [
        "user/getting-started",
        "user/lists-and-items",
        "user/quick-add",
        "user/categories-and-ordering",
        "user/favorites-and-recents",
        "user/shopping-mode",
        "user/offline-and-sync",
        "user/notifications",
        "user/household-and-roles",
        "user/account-and-devices",
        "user/privacy",
      ],
    },
    {
      type: "category",
      label: "Administrator guide",
      collapsible: true,
      collapsed: false,
      items: [
        "admin/installation",
        "admin/deployment",
        "admin/environment",
        "admin/reverse-proxy",
        "admin/oidc",
        "admin/notifications",
        "admin/operations",
        "admin/upgrades",
        "admin/troubleshooting",
        "admin/hardening",
        "admin/security",
      ],
    },
  ],
};

export default sidebars;
