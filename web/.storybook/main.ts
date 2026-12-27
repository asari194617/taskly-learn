import type { StorybookConfig } from "@storybook/nextjs-vite";
export default {
  framework: "@storybook/nextjs-vite",
  stories: ["../src/components/**/*.stories.tsx"],
  addons: ["@storybook/addon-docs", "@storybook/addon-vitest", "@storybook/addon-a11y"],
  typescript: { reactDocgen: false },
  core: { disableTelemetry: true },
} satisfies StorybookConfig;
