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
  ["/lesson-media/em-field-lines.webp", 11],
  ["/lesson-media/em-charge.webp", 12],
  ["/lesson-media/em-drift.webp", 13],
  ["/lesson-media/em-projection.webp", 14],
  ["/lesson-media/em-force.webp", 15],
  ["/lesson-media/em-torque.webp", 16],
  ["/lesson-media/em-orbit.webp", 17],
  ["/lesson-media/em-selector.webp", 18],
  ["/lesson-media/em-element.webp", 19],
  ["/lesson-media/em-loop.webp", 20],
  ["/lesson-media/em-parallel.webp", 21],
  ["/lesson-media/em-wire.webp", 22],
  ["/lesson-media/em-strips.webp", 23],
  ["/lesson-media/em-capacitor.webp", 24],
  ["/lesson-media/em-moments.webp", 25],
  ["/lesson-media/em-flux.webp", 26],
  ["/lesson-media/em-rod.webp", 27],
  ["/lesson-media/em-current.webp", 28],
  ["/lesson-media/em-energy.webp", 29],
  ["/lesson-media/em-coax.webp", 30],
]);

export function lessonDiagramId(path: string) {
  return diagramIds.get(path);
}
