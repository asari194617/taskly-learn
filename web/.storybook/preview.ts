import type { Preview } from "@storybook/nextjs-vite";
import "../src/components/base.css";
export default {
  tags: ["autodocs"],
  parameters: { a11y: { test: "error" }, layout: "padded" },
} satisfies Preview;
