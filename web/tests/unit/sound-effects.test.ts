import { afterEach, beforeEach, expect, it, vi } from "vitest";

const start = vi.fn();
const buffer = { duration: 0.25 };
const connect = vi.fn();

class AudioContextStub {
  state = "suspended";
  destination = {};
  resume = vi.fn(async () => {
    this.state = "running";
  });
  decodeAudioData = vi.fn(async () => buffer);
  createBufferSource() {
    return { start, connect, buffer: undefined };
  }
}

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal("AudioContext", AudioContextStub);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(new ArrayBuffer(8))),
  );
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  Object.defineProperty(navigator, "audioSession", {
    configurable: true,
    value: { type: "auto" },
  });
  start.mockClear();
  connect.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, "audioSession");
  localStorage.clear();
});

it("uses an ambient session and plays decoded clips without refetching them", async () => {
  const { prepareSoundEffects, playSoundEffect } = await import("../../src/lib/sound-effects");
  prepareSoundEffects();
  expect(Reflect.get(navigator, "audioSession").type).toBe("ambient");
  await playSoundEffect("start");
  await playSoundEffect("correct");
  expect(fetch).toHaveBeenCalledTimes(4);
  expect(fetch).toHaveBeenCalledWith("/learn-sounds/correct-v1.mp3");
  expect(start).toHaveBeenCalledTimes(2);
  expect(connect).toHaveBeenCalledTimes(2);
});

it("keeps audio optional when muted or a clip fails to load", async () => {
  const { prepareSoundEffects, playSoundEffect, storeSoundEffectsEnabled } = await import(
    "../../src/lib/sound-effects"
  );
  storeSoundEffectsEnabled(false);
  prepareSoundEffects();
  await playSoundEffect("start");
  expect(fetch).not.toHaveBeenCalled();

  storeSoundEffectsEnabled(true);
  vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 404 }));
  prepareSoundEffects();
  await playSoundEffect("start");
  expect(start).not.toHaveBeenCalled();

  await playSoundEffect("start");
  expect(start).toHaveBeenCalledOnce();
  storeSoundEffectsEnabled(false);
  await playSoundEffect("incorrect");
  expect(start).toHaveBeenCalledOnce();
});
