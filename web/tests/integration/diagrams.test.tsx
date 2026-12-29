import "@testing-library/jest-dom/vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { Course } from "../../src/components/Course";
import { Writing } from "../../src/components/Writing";

const figure = {
  src: "/lesson-media/step-first-order.webp",
  alt: "横軸は時間 t、縦軸は出力 y。応答曲線 A、B、C を表示。",
};

function exercise(onCheck = vi.fn()) {
  return (
    <Writing
      unit="Unit 2　一次遅れ系のステップ応答"
      progress={{ correct: 0, total: 3 }}
      prompt="時定数が最も小さい応答を選んでください。"
      hint=""
      format="choice"
      figure={figure}
      options={["曲線 A", "曲線 B", "曲線 C"]}
      busy={false}
      onClose={vi.fn()}
      onCheck={onCheck}
      onNext={vi.fn()}
      nextLabel="次へ"
    />
  );
}

function browserCanvas() {
  const query = Object.assign(new EventTarget(), { matches: false });
  const removeListener = vi.spyOn(query, "removeEventListener");
  vi.stubGlobal("matchMedia", () => query);
  const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(360);
  const height = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(170);
  vi.stubGlobal("devicePixelRatio", 2);
  let notifyResize: (() => void) | undefined;
  const disconnect = vi.fn();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(notify: () => void) {
        notifyResize = notify;
      }

      observe() {}

      disconnect = disconnect;
    },
  );
  const context = {
    canvas: document.createElement("canvas"),
    fillStyle: "",
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    closePath: vi.fn(),
    fill: vi.fn(() => context.fillStyle),
    stroke: vi.fn(),
    rect: vi.fn(),
    arc: vi.fn(),
    setLineDash: vi.fn(),
    fillText: vi.fn(),
  };
  const getContext = vi
    .spyOn(HTMLCanvasElement.prototype, "getContext")
    .mockImplementation(function (this: HTMLCanvasElement) {
      context.canvas = this;
      return context as unknown as CanvasRenderingContext2D;
    });
  return {
    context,
    getContext,
    disconnect,
    removeListener,
    setDark() {
      query.matches = true;
      act(() => query.dispatchEvent(new Event("change")));
    },
    resize(x: number, y: number) {
      width.mockReturnValue(x);
      height.mockReturnValue(y);
      act(() => notifyResize?.());
    },
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("redraws a WASM exercise diagram when its size and theme change", async () => {
  const { context, disconnect, removeListener, setDark, resize } = browserCanvas();
  const onCheck = vi.fn();
  const user = userEvent.setup();
  const { unmount } = render(exercise(onCheck));
  const canvas = screen.getByRole("img", { name: figure.alt });
  await waitFor(() => expect(canvas).toHaveAttribute("data-rendered", "true"));
  expect(canvas).toHaveAttribute("data-theme", "light");
  expect(canvas).toHaveAttribute("width", "720");
  expect(canvas).toHaveAttribute("height", "340");
  expect(context.fill).toHaveNthReturnedWith(1, "#f3fbfa");
  expect(context.fillText).toHaveBeenCalled();

  resize(360, 170);
  expect(context.clearRect).toHaveBeenCalledTimes(1);
  resize(0, 0);
  expect(context.clearRect).toHaveBeenCalledTimes(1);
  resize(540, 255);
  expect(canvas).toHaveAttribute("width", "1080");
  expect(canvas).toHaveAttribute("height", "510");
  expect(context.setTransform).toHaveBeenLastCalledWith(1.5, 0, 0, 1.5, 0, 0);

  context.fill.mockClear();
  setDark();
  expect(canvas).toHaveAttribute("data-theme", "dark");
  expect(context.fill).toHaveNthReturnedWith(1, "#172c3b");
  await user.click(screen.getByRole("radio", { name: "曲線 A" }));
  await user.click(screen.getByRole("button", { name: "答え合わせ" }));
  expect(onCheck).toHaveBeenCalledWith("曲線 A");

  unmount();
  expect(disconnect).toHaveBeenCalledOnce();
  expect(removeListener).toHaveBeenCalledWith("change", expect.any(Function));
});

it("keeps artwork decorative on the course card", async () => {
  const { context } = browserCanvas();
  const { container } = render(
    <Course
      subject="制御工学IB"
      started={false}
      theme="blue"
      artwork="/lesson-media/waveform.webp"
    />,
  );
  const artwork = container.querySelector("canvas.course-artwork");
  await waitFor(() => expect(artwork).toHaveAttribute("data-rendered", "true"));
  expect(artwork).toHaveAttribute("aria-hidden", "true");
  expect(context.arc).toHaveBeenCalled();
});

it("displays the description if the browser cannot create a Canvas context", () => {
  browserCanvas().getContext.mockReturnValue(null);
  render(exercise());
  expect(screen.getByText(figure.alt)).toBeVisible();
  expect(screen.queryByRole("img", { name: figure.alt })).not.toBeInTheDocument();
});

it("displays the description if a Canvas drawing operation fails", async () => {
  browserCanvas().context.lineTo.mockImplementation(() => {
    throw new Error("Canvas drawing failed");
  });
  render(exercise());
  expect(await screen.findByText(figure.alt)).toBeVisible();
  expect(screen.queryByRole("img", { name: figure.alt })).not.toBeInTheDocument();
});
