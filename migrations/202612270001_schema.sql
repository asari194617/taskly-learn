CREATE TABLE subjects (
    id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    title VARCHAR(128) NOT NULL,
    position SMALLINT UNSIGNED NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uq_subjects_position (position),
    CONSTRAINT chk_subjects_id CHECK (id REGEXP '^[a-zA-Z0-9_-]{1,64}$'),
    CONSTRAINT chk_subjects_title CHECK (CHAR_LENGTH(TRIM(title)) > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE units (
    id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    subject_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    title VARCHAR(128) NOT NULL,
    position SMALLINT UNSIGNED NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uq_units_subject_position (subject_id, position),
    CONSTRAINT fk_units_subject FOREIGN KEY (subject_id) REFERENCES subjects (id),
    CONSTRAINT chk_units_id CHECK (id REGEXP '^[a-zA-Z0-9_-]{1,64}$'),
    CONSTRAINT chk_units_title CHECK (CHAR_LENGTH(TRIM(title)) > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE questions (
    id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    prompt TEXT NOT NULL,
    hint TEXT NOT NULL,
    explanation TEXT NOT NULL,
    required BOOLEAN NOT NULL,
    position SMALLINT UNSIGNED NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uq_questions_unit_position (unit_id, position),
    CONSTRAINT fk_questions_unit FOREIGN KEY (unit_id) REFERENCES units (id),
    CONSTRAINT chk_questions_id CHECK (id REGEXP '^[a-zA-Z0-9_-]{1,64}$'),
    CONSTRAINT chk_questions_prompt CHECK (CHAR_LENGTH(TRIM(prompt)) > 0),
    CONSTRAINT chk_questions_required CHECK (required IN (0, 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE answers (
    question_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    position SMALLINT UNSIGNED NOT NULL COMMENT '0 = model answer, 1+ = alternatives',
    answer_text VARCHAR(500) NOT NULL,
    PRIMARY KEY (question_id, position),
    UNIQUE KEY uq_answers_text (question_id, answer_text),
    CONSTRAINT fk_answers_question FOREIGN KEY (question_id) REFERENCES questions (id),
    CONSTRAINT chk_answers_text CHECK (CHAR_LENGTH(TRIM(answer_text)) > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
