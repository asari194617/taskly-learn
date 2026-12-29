// Catalogs cached by older versions carry the same IDs as the live API.
const diagramIds = new Map([
  ["/lesson-media/waveform.webp", 0],
  ["/lesson-media/step-first-order.webp", 1],
  ["/lesson-media/step-second-order.webp", 2],
  ["/lesson-media/sine-response.webp", 3],
  ["/lesson-media/feedback.webp", 4],
  ["/lesson-media/bode-first-order.webp", 5],
  ["/lesson-media/bode-resonance.webp", 6],
  ["/lesson-media/bode-combined.webp", 7],
  ["/lesson-media/nyquist.webp", 8],
  ["/lesson-media/gain-margin.webp", 9],
  ["/lesson-media/levitation-region.webp", 10],
]);

export function lessonDiagramId(path: string) {
  return diagramIds.get(path);
}
