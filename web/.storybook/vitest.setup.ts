import { beforeEach } from "vitest";

declare module "vitest" {
  interface TaskMeta {
    colorScheme?: "light" | "dark";
  }
}

// Vitest's JSON reporter omits the project name. Record the actual browser setting.
beforeEach(({ task }) => {
  task.meta.colorScheme = window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
});
