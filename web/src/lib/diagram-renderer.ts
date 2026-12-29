import { diagramWasm } from "./diagram-wasm.generated";

export const diagramWidth = 720;
export const diagramHeight = 340;

const palettes = {
  light: ["#f3fbfa", "#214451", "#c6e3e2", "#007e73", "#6b4bb5", "#a25016", "#0b9b8f", "#c2efdf"],
  dark: ["#172c3b", "#e2f0f7", "#3c576a", "#5ce1c5", "#c0a8ff", "#f4bf89", "#47adaf", "#214f4d"],
};
const dashes = [[], [12, 7], [12, 6, 3, 6], [2, 6]];
const alignments = ["left", "center", "right"] as const;

type Theme = keyof typeof palettes;
type DiagramExports = {
  memory: WebAssembly.Memory;
  draw_diagram: (id: number) => number;
};

async function createRenderer() {
  const bytes = Uint8Array.from(atob(diagramWasm), (byte) => byte.charCodeAt(0));
  const decoder = new TextDecoder();
  let active: { context: CanvasRenderingContext2D; palette: string[] } | undefined;
  let diagram: DiagramExports;

  const target = () => {
    if (!active) throw new Error("No diagram canvas is active");
    return active;
  };

  const { instance } = await WebAssembly.instantiate(bytes, {
    canvas: {
      canvas_begin: () => target().context.beginPath(),
      canvas_move_to: (x: number, y: number) => target().context.moveTo(x, y),
      canvas_line_to: (x: number, y: number) => target().context.lineTo(x, y),
      canvas_close: () => target().context.closePath(),
      canvas_fill(color: number) {
        const { context, palette } = target();
        context.fillStyle = palette[color];
        context.fill();
      },
      canvas_stroke(color: number, width: number, line: number) {
        const { context, palette } = target();
        context.strokeStyle = palette[color];
        context.lineWidth = width;
        context.setLineDash(dashes[line]);
        context.stroke();
      },
      canvas_rect(x: number, y: number, width: number, height: number) {
        target().context.rect(x, y, width, height);
      },
      canvas_circle(x: number, y: number, radius: number) {
        const context = target().context;
        context.moveTo(x + radius, y);
        context.arc(x, y, radius, 0, 2 * Math.PI);
      },
      canvas_text(
        offset: number,
        length: number,
        x: number,
        y: number,
        size: number,
        color: number,
        align: number,
      ) {
        const { context, palette } = target();
        const label = decoder.decode(new Uint8Array(diagram.memory.buffer, offset, length));
        context.fillStyle = palette[color];
        context.font = `${size}px system-ui, sans-serif`;
        context.textAlign = alignments[align];
        context.textBaseline = "middle";
        context.fillText(label, x, y);
      },
    },
  });
  diagram = instance.exports as DiagramExports;

  return (context: CanvasRenderingContext2D, id: number, theme: Theme) => {
    active = { context, palette: palettes[theme] };
    try {
      const { width, height } = context.canvas;
      context.setTransform(width / diagramWidth, 0, 0, height / diagramHeight, 0, 0);
      context.clearRect(0, 0, diagramWidth, diagramHeight);
      return diagram.draw_diagram(id) === 1;
    } finally {
      active = undefined;
    }
  };
}

let renderer: ReturnType<typeof createRenderer> | undefined;

export function diagramRenderer() {
  renderer ??= createRenderer();
  return renderer;
}
