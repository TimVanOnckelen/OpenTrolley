import { themes as prismThemes } from "prism-react-renderer";
import type { Config } from "@docusaurus/types";
import type * as Preset from "@docusaurus/preset-classic";

// Defaults deploy to GitHub Pages at https://timvanonckelen.github.io/OpenTrolley/.
// Override for a custom domain: DOCS_URL=https://docs.example.com DOCS_BASE_URL=/ npm run build
const url = process.env.DOCS_URL || "https://timvanonckelen.github.io";
const baseUrl = process.env.DOCS_BASE_URL || "/OpenTrolley/";
const repo = "https://github.com/TimVanOnckelen/OpenTrolley";

const config: Config = {
  title: "OpenTrolley Docs",
  tagline: "Private, self-hosted collaborative shopping lists",
  favicon: "img/favicon.svg",

  future: {
    v4: true,
  },

  url,
  baseUrl,

  organizationName: "TimVanOnckelen",
  projectName: "OpenTrolley",

  // Broken internal links, anchors and markdown links fail the build (CI gate).
  onBrokenLinks: "throw",
  onBrokenAnchors: "throw",

  // ```mermaid code blocks render as diagrams (architecture overview, etc.).
  markdown: {
    format: "detect", // .md files are plain CommonMark (no MDX/JSX parsing), only .mdx is MDX
    mermaid: true,
    hooks: {
      onBrokenMarkdownLinks: "throw",
    },
  },

  i18n: {
    defaultLocale: "en",
    locales: ["en"],
  },

  presets: [
    [
      "classic",
      {
        docs: {
          path: "docs",
          sidebarPath: "./sidebars.ts",
          editUrl: `${repo}/tree/main/website/`,
          routeBasePath: "/",
        },
        blog: false,
        theme: {
          customCss: "./src/css/custom.css",
        },
      } satisfies Preset.Options,
    ],
  ],

  plugins: [
    [
      "@docusaurus/plugin-content-docs",
      {
        id: "developers",
        path: "developers",
        routeBasePath: "developers",
        sidebarPath: "./sidebars-developers.ts",
        editUrl: `${repo}/tree/main/website/`,
      },
    ],
  ],

  themes: ["@docusaurus/theme-mermaid"],

  themeConfig: {
    mermaid: {
      theme: { light: "base", dark: "base" },
      options: {
        fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
        flowchart: {
          curve: "basis",
          padding: 14,
          nodeSpacing: 36,
          rankSpacing: 48,
        },
      },
    },
    colorMode: {
      respectPrefersColorScheme: true,
    },
    navbar: {
      title: "OpenTrolley",
      logo: {
        alt: "OpenTrolley logo",
        src: "img/logo.svg",
      },
      items: [
        {
          type: "docSidebar",
          sidebarId: "docsSidebar",
          position: "left",
          label: "Docs",
        },
        {
          type: "docSidebar",
          docsPluginId: "developers",
          sidebarId: "developersSidebar",
          position: "left",
          label: "Developers",
        },
        {
          href: repo,
          label: "GitHub",
          position: "right",
        },
      ],
    },
    footer: {
      style: "dark",
      links: [
        {
          title: "Docs",
          items: [
            { label: "Overview", to: "/" },
            { label: "User guide", to: "/user/getting-started" },
            { label: "Install with Docker Compose", to: "/admin/installation" },
          ],
        },
        {
          title: "Developers",
          items: [
            { label: "Architecture", to: "/developers/architecture" },
            { label: "Local development", to: "/developers/local-development" },
            { label: "Sync protocol", to: "/developers/sync-protocol" },
          ],
        },
        {
          title: "Community",
          items: [
            { label: "Issues", href: `${repo}/issues` },
            { label: "License (MIT)", href: `${repo}/blob/main/LICENSE` },
          ],
        },
      ],
      copyright: `Copyright © ${new Date().getFullYear()} OpenTrolley contributors. Built with Docusaurus.`,
    },
    prism: {
      theme: prismThemes.github,
      darkTheme: prismThemes.dracula,
      additionalLanguages: ["bash", "yaml", "json", "docker", "ini"],
    },
  } satisfies Preset.ThemeConfig,
};

export default config;
