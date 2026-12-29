import { expect, test, vi } from "vitest";
import { diagramRenderer } from "../../src/lib/diagram-renderer";
import { lessonDiagramId } from "../../src/lib/lesson-diagrams";

function canvasContext() {
  const context = {
    canvas: { width: 1080, height: 510 },
    fillStyle: "",
    strokeStyle: "",
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    closePath: vi.fn(),
    setLineDash: vi.fn(),
    fill: vi.fn(() => context.fillStyle),
    stroke: vi.fn(() => context.strokeStyle),
    rect: vi.fn(),
    arc: vi.fn(),
    fillText: vi.fn(),
  };
  return { context, drawing: context as unknown as CanvasRenderingContext2D };
}

const exercises = [
  "step-first-order",
  "step-second-order",
  "sine-response",
  "feedback",
  "bode-first-order",
  "bode-resonance",
  "bode-combined",
  "nyquist",
  "gain-margin",
  "levitation-region",
  "em-charge",
  "em-drift",
  "em-projection",
  "em-force",
  "em-torque",
  "em-orbit",
  "em-selector",
  "em-element",
  "em-loop",
  "em-parallel",
  "em-wire",
  "em-strips",
  "em-capacitor",
  "em-moments",
  "em-flux",
  "em-rod",
  "em-current",
  "em-energy",
  "em-coax",
];

test("Rust paints geometry and labels for every exercise diagram", async () => {
  const shared = diagramRenderer();
  expect(diagramRenderer()).toBe(shared);
  const draw = await shared;
  for (const exercise of exercises) {
    const id = lessonDiagramId(`/lesson-media/${exercise}.webp`);
    if (id === undefined) throw new Error(`Missing diagram for ${exercise}`);
    const { context, drawing } = canvasContext();
    expect(draw(drawing, id, "light")).toBe(true);
    expect(context.setTransform).toHaveBeenCalledWith(1.5, 0, 0, 1.5, 0, 0);
    expect(context.clearRect).toHaveBeenCalledWith(0, 0, 720, 340);
    expect(context.fill).toHaveNthReturnedWith(1, "#f3fbfa");
    expect(context.lineTo).toHaveBeenCalled();
    expect(context.fillText).toHaveBeenCalled();
    expect(context.lineTo.mock.calls.every((point) => point.every(Number.isFinite))).toBe(true);
  }
});

test("uses the dark palette and draws decorative artwork on a transparent canvas", async () => {
  const draw = await diagramRenderer();
  const { context, drawing } = canvasContext();
  expect(draw(drawing, 1, "dark")).toBe(true);
  expect(context.fill).toHaveNthReturnedWith(1, "#172c3b");
  expect(context.stroke.mock.results.map(({ value }) => value)).toContain("#5ce1c5");

  const field = canvasContext();
  const id = lessonDiagramId("/lesson-media/em-field-lines.webp");
  if (id === undefined) throw new Error("Missing field lines");
  expect(draw(field.drawing, id, "dark")).toBe(true);
  expect(field.context.rect).not.toHaveBeenCalled();
  expect(field.context.lineTo).toHaveBeenCalled();

  const artwork = canvasContext();
  expect(draw(artwork.drawing, 0, "dark")).toBe(true);
  expect(artwork.context.rect).not.toHaveBeenCalled();
  expect(artwork.context.arc).toHaveBeenCalled();
});

test("rejects old or unknown diagram IDs without drawing misleading content", async () => {
  const draw = await diagramRenderer();
  const { context, drawing } = canvasContext();
  expect(lessonDiagramId("/lesson-media/unknown.webp")).toBeUndefined();
  expect(draw(drawing, 99, "light")).toBe(false);
  expect(context.beginPath).not.toHaveBeenCalled();
});
