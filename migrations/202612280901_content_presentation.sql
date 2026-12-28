-- Keep the existing formats on the wire while older web releases are in use.
ALTER TABLE subjects
    ADD COLUMN theme ENUM('teal', 'blue') NOT NULL DEFAULT 'teal',
    ADD COLUMN icon ENUM('book', 'activity') NOT NULL DEFAULT 'book',
    ADD COLUMN artwork VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
    ADD CONSTRAINT chk_subjects_artwork CHECK (
        artwork = '' OR artwork REGEXP '^/lesson-media/[a-z0-9][a-z0-9_-]{0,95}[.](webp|png|jpg)$'
    );

ALTER TABLE questions
    ADD COLUMN general_choice BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN figure_src VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
    ADD COLUMN figure_alt VARCHAR(500) NOT NULL DEFAULT '',
    ADD CONSTRAINT chk_questions_general_choice CHECK (
        general_choice IN (0, 1) AND (general_choice = 0 OR format IN ('grammar', 'reading'))
    ),
    ADD CONSTRAINT chk_questions_figure CHECK (
        (figure_src = '' AND figure_alt = '') OR
        (figure_src REGEXP '^/lesson-media/[a-z0-9][a-z0-9_-]{0,95}[.](webp|png|jpg)$'
         AND CHAR_LENGTH(TRIM(figure_alt)) > 0)
    );

UPDATE subjects
SET theme = 'blue', icon = 'activity', artwork = '/lesson-media/waveform.webp'
WHERE id = 'ctrl-eng-1b';

UPDATE questions
SET general_choice = TRUE
WHERE format = 'reading' AND unit_id IN (
    SELECT id FROM units WHERE subject_id = 'ctrl-eng-1b'
);

UPDATE questions
SET figure_src = '/lesson-media/step-first-order.webp',
    figure_alt = '横軸は時間 t、縦軸は出力 y。応答曲線 A、B、C が 0 から 1 に近づき、t = 1 秒では A が約 0.63、B が約 0.28、C が約 0.18。'
WHERE id = 'ce-02-01';

UPDATE questions
SET figure_src = '/lesson-media/step-second-order.webp',
    figure_alt = '横軸は時間 t、縦軸は出力 y。曲線 A は最終値 1 を一度越えて振動しながら近づき、B と C は 1 を越えずに近づく。'
WHERE id = 'ce-03-01';

UPDATE questions
SET figure_src = '/lesson-media/feedback.webp',
    figure_alt = '目標値 R が加算点の正の端子に入り、誤差 E が伝達関数 P の箱を通って出力 Y になる。Y は下側の経路で加算点の負の端子に戻る。'
WHERE id = 'ce-04-01';

UPDATE questions
SET figure_src = '/lesson-media/sine-response.webp',
    figure_alt = '整定後の入力 u と出力 y の正弦波。両者の周期は同じ。入力の振幅は 1、出力の振幅は 0.5 で、出力の山は入力より右にずれている。'
WHERE id = 'ce-06-01';

UPDATE questions
SET figure_src = '/lesson-media/bode-first-order.webp',
    figure_alt = '1 次遅れのゲイン線図。角周波数の横軸は対数目盛。折れ線近似は 1 rad/s までは 0 dB で、それ以降は 10 rad/s で −20 dB、100 rad/s で −40 dB を通る。'
WHERE id = 'ce-07-01';

UPDATE questions
SET figure_src = '/lesson-media/bode-resonance.webp',
    figure_alt = '減衰比 0.1、0.3、0.8 のゲイン線図。0.1 と 0.3 の曲線は 0 dB より上に山があり、0.8 の曲線は低周波側から下がり続ける。'
WHERE id = 'ce-08-01';

UPDATE questions
SET figure_src = '/lesson-media/bode-combined.webp',
    figure_alt = '実線は厳密なゲイン、破線は折れ線近似。破線は 0.1 rad/s で −40 dB、1 と 10 rad/s で −20 dB、100 rad/s で −40 dB を通る。'
WHERE id = 'ce-09-01';

UPDATE questions
SET figure_src = '/lesson-media/nyquist.webp',
    figure_alt = '複素平面上で K = 2 の軌跡は中心 (−1, 0) の円を反時計回りに一周する。K = 0.75 の軌跡は −0.75 と 0 の間を直径とする円を描く。'
WHERE id = 'ce-10-01';

UPDATE questions
SET figure_src = '/lesson-media/gain-margin.webp',
    figure_alt = '左図はゲイン、右図は位相。縦の補助線は位相が −180° の約 3.32 rad/s を示し、この角周波数でゲインは約 −6 dB。'
WHERE id = 'ce-11-01';

UPDATE questions
SET figure_src = '/lesson-media/levitation-region.webp',
    figure_alt = '横軸は比例ゲイン Kₚ、縦軸は微分ゲイン Kᴅ。塗られた範囲は Kₚ = 500 より右で Kᴅ = Kₚ/30 より上。両境界は破線。A (600, 30) は範囲内、B (600, 19)、C (500, 25)、D (450, 30) は塗られていない。'
WHERE id = 'ce-12-01';
