// Local development, Storybook and preview builds must never submit to production.
export const siteOrigin = "https://learn.taskly.iy0306.com";
export const apiOrigin = "https://api.learn.taskly.iy0306.com";

export function learnerEndpoint(path: "/api/catalog" | "/api/check", origin = location.origin) {
  return origin === siteOrigin ? apiOrigin + path : path;
}
