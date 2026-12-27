START TRANSACTION;

UPDATE units SET vocabulary = '[
    {"term": "graph", "meaning": "グラフ", "forms": ["graphs"]},
    {"term": "relationship", "meaning": "関係", "forms": ["relationships"]},
    {"term": "temperature", "meaning": "温度", "forms": ["temperatures"]},
    {"term": "out of order", "meaning": "故障している"},
    {"term": "vibration", "meaning": "振動", "forms": ["vibrations"]},
    {"term": "wiring diagram", "meaning": "配線図", "forms": ["wiring diagrams"]},
    {"term": "output voltage", "meaning": "出力電圧"},
    {"term": "pressure", "meaning": "圧力"},
    {"term": "accurate", "meaning": "正確な"},
    {"term": "detect", "meaning": "検出する", "forms": ["detects"]},
    {"term": "transparent", "meaning": "透明な"}
]' WHERE id = 'se-1' AND subject_id = 'science-english';

UPDATE units SET vocabulary = '[
    {"term": "measurement result", "meaning": "測定結果", "forms": ["measurement results", "results of the measurements"]},
    {"term": "save", "meaning": "保存する", "forms": ["saved", "saving"]},
    {"term": "store", "meaning": "保存する", "forms": ["stored", "storing"]},
    {"term": "power outage", "meaning": "停電", "forms": ["the power went out"]},
    {"term": "by the time", "meaning": "〜するまでに"}
]' WHERE id = 'se-2' AND subject_id = 'science-english';

UPDATE units SET vocabulary = '[
    {"term": "instrument", "meaning": "計器", "forms": ["instruments"]},
    {"term": "calibrate", "meaning": "校正する", "forms": ["calibrated", "calibration"]},
    {"term": "automatically", "meaning": "自動的に"},
    {"term": "permission", "meaning": "許可"},
    {"term": "regulation", "meaning": "規則", "forms": ["regulations"]},
    {"term": "setting", "meaning": "設定", "forms": ["settings"]},
    {"term": "dedicated cable", "meaning": "専用のケーブル", "forms": ["special cable"]},
    {"term": "vibration", "meaning": "振動", "forms": ["vibrations"]}
]' WHERE id = 'se-3' AND subject_id = 'science-english';

UPDATE units SET vocabulary = '[
    {"term": "operator", "meaning": "作業者", "forms": ["operators"]},
    {"term": "safety glasses", "meaning": "保護眼鏡"},
    {"term": "valve", "meaning": "弁、バルブ", "forms": ["valves"]},
    {"term": "flow rate", "meaning": "流量", "forms": ["flow rates"]},
    {"term": "pipe", "meaning": "管、配管", "forms": ["pipes"]},
    {"term": "by hand", "meaning": "手で"},
    {"term": "inspect", "meaning": "点検する", "forms": ["inspected", "inspection"]},
    {"term": "adjust", "meaning": "調節する", "forms": ["adjusted"]}
]' WHERE id = 'se-4' AND subject_id = 'science-english';

UPDATE units SET vocabulary = '[
    {"term": "waveform", "meaning": "波形", "forms": ["waveforms"]},
    {"term": "monitor", "meaning": "監視する", "forms": ["monitoring", "monitors"]},
    {"term": "liquid level", "meaning": "液面の高さ"},
    {"term": "thickness", "meaning": "厚さ"},
    {"term": "replace", "meaning": "交換する", "forms": ["replaced"]},
    {"term": "freezing point", "meaning": "凝固点"},
    {"term": "constant pressure", "meaning": "一定の圧力"},
    {"term": "contract", "meaning": "収縮する", "forms": ["contracts"]},
    {"term": "procedure", "meaning": "手順", "forms": ["procedures"]}
]' WHERE id = 'se-5' AND subject_id = 'science-english';

UPDATE units SET vocabulary = '[
    {"term": "weigh", "meaning": "重さを量る", "forms": ["weighing", "weighed"]},
    {"term": "sample", "meaning": "試料、サンプル", "forms": ["samples"]},
    {"term": "surface", "meaning": "表面", "forms": ["surfaces"]},
    {"term": "lens", "meaning": "レンズ", "forms": ["lenses"]},
    {"term": "repeat", "meaning": "繰り返す", "forms": ["repeated"]},
    {"term": "technician", "meaning": "技術者", "forms": ["technicians"]},
    {"term": "wiring diagram", "meaning": "配線図", "forms": ["wiring diagrams"]},
    {"term": "brightness", "meaning": "明るさ"},
    {"term": "knob", "meaning": "つまみ", "forms": ["knobs"]}
]' WHERE id = 'se-6' AND subject_id = 'science-english';

UPDATE units SET vocabulary = '[
    {"term": "humidity", "meaning": "湿度"},
    {"term": "instrument", "meaning": "計器", "forms": ["instruments"]},
    {"term": "pressure", "meaning": "圧力"},
    {"term": "alarm", "meaning": "警報、警報器", "forms": ["alarms"]},
    {"term": "observe", "meaning": "観察する", "forms": ["observed"]},
    {"term": "noise", "meaning": "ノイズ、雑音"},
    {"term": "waterproof", "meaning": "防水の"},
    {"term": "load", "meaning": "荷物、負荷", "forms": ["loads"]},
    {"term": "laser", "meaning": "レーザー", "forms": ["lasers"]}
]' WHERE id = 'se-7' AND subject_id = 'science-english';

UPDATE units SET vocabulary = '[
    {"term": "drive", "meaning": "駆動する", "forms": ["drives"]},
    {"term": "conveyor", "meaning": "コンベヤー、搬送装置", "forms": ["conveyors"]},
    {"term": "consume", "meaning": "消費する", "forms": ["consumes"]},
    {"term": "terminal", "meaning": "端子", "forms": ["terminals"]},
    {"term": "protective cover", "meaning": "保護カバー", "forms": ["protective covers"]},
    {"term": "vibration", "meaning": "振動", "forms": ["vibrations", "vibrate"]},
    {"term": "bracket", "meaning": "取付金具", "forms": ["brackets"]},
    {"term": "frame", "meaning": "枠、フレーム", "forms": ["frames"]},
    {"term": "log", "meaning": "記録、ログ", "forms": ["logs"]}
]' WHERE id = 'se-8' AND subject_id = 'science-english';

UPDATE units SET vocabulary = '[
    {"term": "enclosure", "meaning": "筐体、装置を覆うケース", "forms": ["housing"]},
    {"term": "recycled aluminum", "meaning": "再生アルミニウム", "forms": ["recycled aluminium"]},
    {"term": "during operation", "meaning": "運転中に"},
    {"term": "pressure", "meaning": "圧力"},
    {"term": "attach", "meaning": "取り付ける", "forms": ["attached", "mounted"]},
    {"term": "frequency", "meaning": "周波数", "forms": ["frequencies"]},
    {"term": "controller", "meaning": "制御器", "forms": ["controllers"]},
    {"term": "bend", "meaning": "曲げる", "forms": ["bending"]},
    {"term": "circuit board", "meaning": "回路基板", "forms": ["circuit boards"]}
]' WHERE id = 'se-9' AND subject_id = 'science-english';

UPDATE units SET vocabulary = '[
    {"term": "filter", "meaning": "フィルター、ろ過器", "forms": ["filters"]},
    {"term": "replace", "meaning": "交換する", "forms": ["replacing", "replaced"]},
    {"term": "solution", "meaning": "溶液", "forms": ["solutions"]},
    {"term": "data logger", "meaning": "データ記録装置", "forms": ["data loggers"]},
    {"term": "reading", "meaning": "測定値", "forms": ["readings"]},
    {"term": "exceed", "meaning": "〜を超える", "forms": ["exceeds"]},
    {"term": "connector", "meaning": "コネクター、接続端子", "forms": ["connectors"]},
    {"term": "drop out", "meaning": "途中で途切れる", "forms": ["dropped out"]},
    {"term": "mean", "meaning": "平均値", "forms": ["average"]},
    {"term": "decimal place", "meaning": "小数点以下の桁", "forms": ["decimal places"]}
]' WHERE id = 'se-10' AND subject_id = 'science-english';

UPDATE units SET vocabulary = '[
    {"term": "switch off", "meaning": "電源が切れる、停止する", "forms": ["switches off"]},
    {"term": "chamber", "meaning": "槽、装置内の空間", "forms": ["chambers"]},
    {"term": "below", "meaning": "〜未満に、〜を下回って"},
    {"term": "route", "meaning": "決めた経路に通す", "forms": ["routed"]},
    {"term": "channel", "meaning": "溝、通路", "forms": ["channels"]},
    {"term": "calibration", "meaning": "校正"},
    {"term": "displayed value", "meaning": "表示値", "forms": ["displayed values"]},
    {"term": "guard", "meaning": "安全カバー", "forms": ["guards"]},
    {"term": "restart", "meaning": "再始動する", "forms": ["restarts"]},
    {"term": "flow rate", "meaning": "流量", "forms": ["flow rates"]},
    {"term": "pressure drop", "meaning": "圧力損失、圧力の低下"},
    {"term": "upstream", "meaning": "上流側に"},
    {"term": "blade", "meaning": "羽根", "forms": ["blades"]}
]' WHERE id = 'se-11' AND subject_id = 'science-english';

COMMIT;
