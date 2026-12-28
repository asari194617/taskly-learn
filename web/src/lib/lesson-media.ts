export function isLessonMediaPath(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\/lesson-media\/[a-z0-9][a-z0-9_-]{0,95}\.(?:webp|png|jpg)$/.test(value)
  );
}
