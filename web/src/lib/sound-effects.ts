const files = {
  start: "/learn-sounds/start-v1.mp3",
  correct: "/learn-sounds/correct-v1.mp3",
  incorrect: "/learn-sounds/incorrect-v1.mp3",
  complete: "/learn-sounds/complete-v1.mp3",
} as const;
type SoundEffect = keyof typeof files;
const paths: readonly string[] = Object.values(files);
const preferenceKey = "taskly.learn.sound-effects";

export function isSoundEffectPath(path: string) {
  return paths.includes(path);
}

let enabledInMemory = true;
let context: AudioContext | undefined;
let ready: Promise<void> | undefined;
const buffers = new Map<SoundEffect, Promise<AudioBuffer>>();

export function soundEffectsEnabled() {
  try {
    return localStorage.getItem(preferenceKey) !== "off";
  } catch {
    return enabledInMemory;
  }
}

export function storeSoundEffectsEnabled(enabled: boolean) {
  enabledInMemory = enabled;
  try {
    localStorage.setItem(preferenceKey, enabled ? "on" : "off");
  } catch {
    // Browsers that block local storage can still mute this page.
  }
}

function loadBuffer(audio: AudioContext, effect: SoundEffect) {
  let buffer = buffers.get(effect);
  if (!buffer) {
    buffer = fetch(files[effect])
      .then((response) => {
        if (!response.ok) throw new Error("Sound effect unavailable");
        return response.arrayBuffer();
      })
      .then((bytes) => audio.decodeAudioData(bytes))
      .catch((error: unknown) => {
        buffers.delete(effect);
        throw error;
      });
    buffers.set(effect, buffer);
  }
  return buffer;
}

// Call during a learner gesture so asynchronous grading can play a cue later.
export function prepareSoundEffects() {
  if (!soundEffectsEnabled() || typeof AudioContext === "undefined") return;
  try {
    if (!context) {
      const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
      if (session) session.type = "ambient";
      context = new AudioContext();
    }
    ready = context.state === "running" ? Promise.resolve() : context.resume();
    void ready.catch(() => {});
    for (const effect of Object.keys(files) as SoundEffect[]) {
      void loadBuffer(context, effect).catch(() => {});
    }
  } catch {
    // An unavailable audio session must never interrupt an exercise.
  }
}

export async function playSoundEffect(effect: SoundEffect) {
  const audio = context;
  if (!audio || !soundEffectsEnabled() || document.hidden) return;
  const requested = performance.now();
  try {
    const [buffer] = await Promise.all([loadBuffer(audio, effect), ready]);
    if (
      audio.state !== "running" ||
      !soundEffectsEnabled() ||
      document.hidden ||
      performance.now() - requested > 1000
    )
      return;
    const source = audio.createBufferSource();
    source.buffer = buffer;
    source.connect(audio.destination);
    source.start();
  } catch {
    // Sound is optional when decoding, loading, or playback fails.
  }
}
