START TRANSACTION;

INSERT INTO units (id, subject_id, title, position) VALUES
    ('se-8', 'science-english', '期末対策｜構文・文法', 8),
    ('se-9', 'science-english', '期末対策｜英語への書き換え', 9),
    ('se-10', 'science-english', '期末対策｜短い技術英作文', 10),
    ('se-11', 'science-english', '期末対策｜技術英文の読解・和訳', 11);

-- 期末対策｜構文・文法
INSERT INTO questions (id, unit_id, prompt, hint, explanation, required, position, format, passage, options) VALUES
    ('se-8-1', 'se-8', '英文全体の主節の動詞を選んでください。', 'that は conveyor までで一区切りです。', 'that drives the conveyor が motor を修飾します。主節は The motor ... consumes little power. です。', 1, 1, 'grammar', 'The motor that drives the conveyor consumes little power.', '["drives", "consumes", "conveyor", "power"]'),
    ('se-8-2', 'se-8', '「端子は保護カバーで覆われている」という意味になるように、空欄を埋めてください。', '主語の terminals は複数形です。', '複数主語の現在の受動態は are ＋ 過去分詞です。ここでは covered が過去分詞です。', 1, 2, 'grammar', 'The terminals ___ by a protective cover.', '["are covering", "is covered", "are covered", "have covered"]'),
    ('se-8-3', 'se-8', '「振動を調べるために立ち止まった」という意味になるように、空欄を埋めてください。', '振動の確認は、立ち止まった目的です。', 'stop to do は「〜するために立ち止まる」、stop doing は「〜するのをやめる」です。', 1, 3, 'grammar', 'The engineer stopped ___ the vibration.', '["to check", "checking", "check", "to checking"]'),
    ('se-8-4', 'se-8', 'attached to the frame が修飾する語を選んでください。', '過去分詞のかたまりの直前に注目してください。', 'attached to the frame は bracket を後ろから説明します。主節の動詞は supports です。', 1, 4, 'grammar', 'The bracket attached to the frame supports the cable.', '["frame", "cable", "supports", "bracket"]'),
    ('se-8-5', 'se-8', '「ログを確認する必要はない」という意味になるように、空欄を埋めてください。', '必要がないことと、禁止されていることを区別します。', 'do not have to は「〜する必要はない」です。must not は「〜してはいけない」を表します。', 0, 5, 'grammar', 'You ___ check the log.', '["must not", "do not have to", "are not allowed to", "cannot"]'),
    ('se-8-6', 'se-8', '前置詞の直後に入る語を選んでください。', 'at と合わせて「その速度で」を表します。', '前置詞の直後には which を置きます。at which the fan begins to vibrate が speed を説明します。', 0, 6, 'grammar', 'This is the speed at ___ the fan begins to vibrate.', '["what", "that", "which", "where"]');

INSERT INTO answers (question_id, position, answer_text) VALUES
    ('se-8-1', 0, 'consumes'),
    ('se-8-2', 0, 'are covered'),
    ('se-8-3', 0, 'to check'),
    ('se-8-4', 0, 'bracket'),
    ('se-8-5', 0, 'do not have to'),
    ('se-8-6', 0, 'which');

-- 期末対策｜英語への書き換え
INSERT INTO questions (id, unit_id, prompt, hint, explanation, required, position, format, passage, options) VALUES
    ('se-9-1', 'se-9', '「この筐体は再生アルミニウムで作られている。」を、筐体を主語にして英語にしてください。', '材質を表すときは be made of や be made from が使えます。', '筐体が作られる側なので、主語に置き、is made を続けます。recycled が aluminium を修飾します。', 1, 1, 'rewrite', '', NULL),
    ('se-9-2', 'se-9', '「運転中にカバーを開けてはいけない。」を must を使って英語にしてください。', '禁止は must not で表します。', 'must not の後に動詞の原形を続けます。運転中は during operation や while the machine is running で表せます。', 1, 2, 'rewrite', '', NULL),
    ('se-9-3', 'se-9', '「圧力を記録するために、装置にセンサーを取り付けた。」を、to 不定詞で目的を示して英語にしてください。', '「取り付ける」は attach または mount が使えます。', 'to record the pressure が取り付けの目的です。動作主体を示す能動態でも、センサーを主語にした受動態でも表せます。', 1, 3, 'rewrite', '', NULL),
    ('se-9-4', 'se-9', '「これは、制御器が信号を受信する周波数です。」を、at which を使って英語にしてください。', '先行詞は the frequency です。', 'at which は「その周波数で」を表します。関係節内の主語は the controller です。', 1, 4, 'rewrite', '', NULL),
    ('se-9-5', 'se-9', '「試験中はケーブルを曲げないようにしてください。」を、avoid を使って英語にしてください。', 'avoid の後には動名詞を置きます。', 'avoid bending the cable で「ケーブルを曲げるのを避ける」を表します。', 0, 5, 'rewrite', '', NULL),
    ('se-9-6', 'se-9', '「上部の穴を通る空気が基板を冷却する。」を、現在分詞で「空気」を修飾して英語にしてください。', '「〜を通る」は flow through や pass through が使えます。', 'flowing through ... は air の後置修飾です。主節の動詞は cools です。', 0, 6, 'rewrite', '', NULL);

INSERT INTO answers (question_id, position, answer_text) VALUES
    ('se-9-1', 0, 'This enclosure is made of recycled aluminum.'),
    ('se-9-1', 1, 'This housing is made from recycled aluminium.'),
    ('se-9-2', 0, 'You must not open the cover during operation.'),
    ('se-9-2', 1, 'The cover must not be opened while the machine is running.'),
    ('se-9-3', 0, 'We attached a sensor to the device to record the pressure.'),
    ('se-9-3', 1, 'A sensor was mounted on the device to record the pressure.'),
    ('se-9-4', 0, 'This is the frequency at which the controller receives the signal.'),
    ('se-9-4', 1, 'This is the frequency at which the controller receives signals.'),
    ('se-9-5', 0, 'Avoid bending the cable during the test.'),
    ('se-9-5', 1, 'Please avoid bending the cable while the test is in progress.'),
    ('se-9-6', 0, 'Air flowing through the upper holes cools the circuit board.'),
    ('se-9-6', 1, 'The air passing through the holes at the top cools the circuit board.');

-- 期末対策｜短い技術英作文
INSERT INTO questions (id, unit_id, prompt, hint, explanation, required, position, format, passage, options) VALUES
    ('se-10-1', 'se-10', '装置の取扱説明書に載せる注意を書いてください。交換の対象はフィルターです。交換前にポンプを停止します。英語1文で書いてください。', '指示は動詞の原形で始められます。「交換する前に」は before を使えます。', '命令形で停止を指示し、before で「停止 → 交換」の順序を明確にします。', 1, 1, 'composition', '', NULL),
    ('se-10-2', 'se-10', '実験記録に結果を書いてください。対象は溶液です。加熱中に温度が20 °Cから35 °Cまで上がりました。英語1文で書いてください。', '変化の始点と終点は from A to B で示せます。', '過去形の rose や increased を使います。20 °Cと35 °Cは差ではなく、始点と終点です。', 1, 2, 'composition', '', NULL),
    ('se-10-3', 'se-10', '装置の仕様を書いてください。データロガーは10秒ごとに圧力を測り、測定値をメモリーカードに保存します。英語1文で書いてください。', '間隔は every ten seconds、保存先は on a memory card で表せます。', '主語は the data logger。測定間隔と保存先の両方を入れ、measure と store をつなぎます。', 1, 3, 'composition', '', NULL),
    ('se-10-4', 'se-10', '冷却ファンの動作を説明してください。温度が40 °Cを超えるとファンが自動的に始動します。英語1文で書いてください。', '条件には when や if が使えます。「超える」は exceeds などで表せます。', 'exceeds や rises above は「超える」です。40 °Cちょうどを含む at or above とは意味が違います。', 1, 4, 'composition', '', NULL),
    ('se-10-5', 'se-10', '点検報告を書いてください。初回の試験で信号が途切れたため、コネクターを交換しました。英語1文で書いてください。', 'because などを使って、故障と交換の因果関係を示します。', '信号が途切れたことが交換の理由です。試験と交換の両方を過去の出来事として書きます。', 0, 5, 'composition', '', NULL),
    ('se-10-6', 'se-10', '作業手順に測定値の処理を書いてください。3回測定して平均を求め、その値を小数第2位まで丸めます。英語1〜2文で書いてください。', '「平均を求める」は calculate the mean、「小数第2位まで」は to two decimal places です。', '3回の測定、平均の計算、平均値の丸めを順に書きます。two decimal places は有効数字2桁とは異なります。', 0, 6, 'composition', '', NULL);

INSERT INTO answers (question_id, position, answer_text) VALUES
    ('se-10-1', 0, 'Stop the pump before replacing the filter.'),
    ('se-10-1', 1, 'Turn off the pump before you replace the filter.'),
    ('se-10-2', 0, 'The temperature of the solution rose from 20 °C to 35 °C during heating.'),
    ('se-10-2', 1, 'The solution warmed from 20 °C to 35 °C while it was being heated.'),
    ('se-10-3', 0, 'The data logger measures pressure every ten seconds and stores the readings on a memory card.'),
    ('se-10-3', 1, 'Every 10 seconds, the data logger measures the pressure and saves the result to a memory card.'),
    ('se-10-4', 0, 'The cooling fan starts automatically when the temperature exceeds 40 °C.'),
    ('se-10-4', 1, 'If the temperature rises above 40 °C, the cooling fan switches on automatically.'),
    ('se-10-5', 0, 'We replaced the connector because the signal dropped out during the first test.'),
    ('se-10-5', 1, 'The connector was replaced because the signal was interrupted during the initial test.'),
    ('se-10-6', 0, 'Take three measurements and calculate the mean. Round the mean to two decimal places.'),
    ('se-10-6', 1, 'Measure three times, then calculate the average and round it to two decimal places.');

-- 期末対策｜技術英文の読解・和訳
INSERT INTO questions (id, unit_id, prompt, hint, explanation, required, position, format, passage, options) VALUES
    ('se-11-1', 'se-11', '英文の内容に合うものを選んでください。', 'only when の後に、ファンが止まる条件が書かれています。', 'ヒーター停止後もファンは回り続けます。below 30 °C は30 °C未満を表します。', 1, 1, 'reading', 'The fan keeps running after the heater switches off. It stops only when the chamber cools below 30 °C.', '["ヒーターとファンは同時に止まる。", "ヒーター停止後、槽内が30 °C未満になるとファンが止まる。", "槽内が30 °Cに達するとヒーターが動き出す。", "ファンは槽内が30 °Cを超えると止まる。"]'),
    ('se-11-2', 'se-11', '英文を日本語に訳してください。', 'routed through ... はケーブルの説明です。主節の動詞は are protected です。', 'routed は「通された、配線された」を表します。are protected by は「〜で保護されている」です。', 1, 2, 'translation', 'The cables routed through the lower channel are protected by a metal cover.', NULL),
    ('se-11-3', 'se-11', '校正をやり直すのは、どのような場合ですか。', 'differs from A by B は「AとBの分だけ違う」を表します。', 'more than 0.2 g は0.2 gを超える差です。表示値が50 gより大きくても小さくても、その差で判断します。', 1, 3, 'reading', 'Check the scale with a 50 g weight before use. Repeat the calibration if the displayed value differs from 50 g by more than 0.2 g.', '["表示値が50 gちょうどの場合。", "表示値が0.2 gを下回る場合。", "表示値と50 gの差が0.2 gちょうどの場合。", "表示値と50 gの差が0.2 gを超える場合。"]'),
    ('se-11-4', 'se-11', '英文を日本語に訳してください。', 'must not は禁止を表します。guard はここでは安全カバーです。', 'while は安全カバーが開いている間を示します。その間はコントローラーによるモーターの再始動が禁止されています。', 1, 4, 'translation', 'The controller must not restart the motor while the guard is open.', NULL),
    ('se-11-5', 'se-11', '試験結果から分かることを選んでください。', 'but の前後で、粒子の捕集と圧力損失を比較しています。', 'AはBより多くの粒子を捕集し、同時に圧力損失も大きくなりました。流量は同一条件です。', 0, 5, 'reading', 'The team tested two filters at the same flow rate. Filter A trapped more particles, but it also caused a larger pressure drop than filter B.', '["AはBより多くの粒子を捕集し、圧力損失も大きかった。", "AはBより流量が大きかった。", "BはAより多くの粒子を捕集した。", "AとBの圧力損失は同じだった。"]'),
    ('se-11-6', 'se-11', '英文を日本語に訳してください。', 'upstream は「上流側」です。to keep ... from ... は設置の目的を示します。', 'that filters dust が screen を修飾し、to keep dust from reaching the blades が設置の目的を示します。', 0, 6, 'translation', 'A screen that filters dust is installed upstream of the fan to keep dust from reaching the blades.', NULL);

INSERT INTO answers (question_id, position, answer_text) VALUES
    ('se-11-1', 0, 'ヒーター停止後、槽内が30 °C未満になるとファンが止まる。'),
    ('se-11-2', 0, '下側の溝を通るケーブルは金属製のカバーで保護されている。'),
    ('se-11-2', 1, '下部の溝に通されたケーブルは金属カバーで保護されている。'),
    ('se-11-3', 0, '表示値と50 gの差が0.2 gを超える場合。'),
    ('se-11-4', 0, '安全カバーが開いている間、制御器はモーターを再始動してはならない。'),
    ('se-11-4', 1, '保護カバーが開いている間は、コントローラーがモーターを再起動してはいけない。'),
    ('se-11-5', 0, 'AはBより多くの粒子を捕集し、圧力損失も大きかった。'),
    ('se-11-6', 0, 'ほこりを取り除く網がファンの上流側に設置され、ほこりが羽根に届くのを防いでいる。'),
    ('se-11-6', 1, 'ほこりが羽根まで届かないように、ほこりを除去するスクリーンがファンの上流に設置されている。');

COMMIT;
