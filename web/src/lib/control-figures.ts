import firstOrderStep from "../assets/control-engineering/step-first-order.webp";
import secondOrderStep from "../assets/control-engineering/step-second-order.webp";
import feedback from "../assets/control-engineering/feedback.webp";
import sineResponse from "../assets/control-engineering/sine-response.webp";
import firstOrderBode from "../assets/control-engineering/bode-first-order.webp";
import resonanceBode from "../assets/control-engineering/bode-resonance.webp";
import combinedBode from "../assets/control-engineering/bode-combined.webp";
import nyquist from "../assets/control-engineering/nyquist.webp";
import gainMargin from "../assets/control-engineering/gain-margin.webp";
import levitationRegion from "../assets/control-engineering/levitation-region.webp";
import type { ExerciseFigure } from "../components/Writing";

export const controlEngineeringId = "ctrl-eng-1b";

export const controlFigures = new Map<string, ExerciseFigure>([
  [
    "ce-02-01",
    {
      src: firstOrderStep,
      alt: "横軸は時間 t、縦軸は出力 y。応答曲線 A、B、C が 0 から 1 に近づき、t = 1 秒では A が約 0.63、B が約 0.28、C が約 0.18。",
    },
  ],
  [
    "ce-03-01",
    {
      src: secondOrderStep,
      alt: "横軸は時間 t、縦軸は出力 y。曲線 A は最終値 1 を一度越えて振動しながら近づき、B と C は 1 を越えずに近づく。",
    },
  ],
  [
    "ce-04-01",
    {
      src: feedback,
      alt: "目標値 R が加算点の正の端子に入り、誤差 E が伝達関数 P の箱を通って出力 Y になる。Y は下側の経路で加算点の負の端子に戻る。",
    },
  ],
  [
    "ce-06-01",
    {
      src: sineResponse,
      alt: "整定後の入力 u と出力 y の正弦波。両者の周期は同じ。入力の振幅は 1、出力の振幅は 0.5 で、出力の山は入力より右にずれている。",
    },
  ],
  [
    "ce-07-01",
    {
      src: firstOrderBode,
      alt: "1 次遅れのゲイン線図。角周波数の横軸は対数目盛。折れ線近似は 1 rad/s までは 0 dB で、それ以降は 10 rad/s で −20 dB、100 rad/s で −40 dB を通る。",
    },
  ],
  [
    "ce-08-01",
    {
      src: resonanceBode,
      alt: "減衰比 0.1、0.3、0.8 のゲイン線図。0.1 と 0.3 の曲線は 0 dB より上に山があり、0.8 の曲線は低周波側から下がり続ける。",
    },
  ],
  [
    "ce-09-01",
    {
      src: combinedBode,
      alt: "実線は厳密なゲイン、破線は折れ線近似。破線は 0.1 rad/s で −40 dB、1 と 10 rad/s で −20 dB、100 rad/s で −40 dB を通る。",
    },
  ],
  [
    "ce-10-01",
    {
      src: nyquist,
      alt: "複素平面上で K = 2 の軌跡は中心 (−1, 0) の円を反時計回りに一周する。K = 0.75 の軌跡は −0.75 と 0 の間を直径とする円を描く。",
    },
  ],
  [
    "ce-11-01",
    {
      src: gainMargin,
      alt: "左図はゲイン、右図は位相。縦の補助線は位相が −180° の約 3.32 rad/s を示し、この角周波数でゲインは約 −6 dB。",
    },
  ],
  [
    "ce-12-01",
    {
      src: levitationRegion,
      alt: "横軸は比例ゲイン Kₚ、縦軸は微分ゲイン Kᴅ。塗られた範囲は Kₚ = 500 より右で Kᴅ = Kₚ/30 より上。両境界は破線。A (600, 30) は範囲内、B (600, 19)、C (500, 25)、D (450, 30) は塗られていない。",
    },
  ],
]);
