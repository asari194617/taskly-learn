ALTER TABLE questions
    ADD COLUMN format ENUM('writing', 'grammar', 'rewrite', 'composition', 'reading', 'translation') NOT NULL DEFAULT 'writing',
    ADD COLUMN passage TEXT NOT NULL DEFAULT (''),
    ADD COLUMN options JSON,
    ADD CONSTRAINT chk_questions_options CHECK (
        (format IN ('grammar', 'reading') AND options IS NOT NULL
         AND JSON_TYPE(options) = 'ARRAY' AND JSON_LENGTH(options) BETWEEN 2 AND 6)
        OR (format NOT IN ('grammar', 'reading') AND options IS NULL)
    ),
    ADD CONSTRAINT chk_questions_passage CHECK (
        format NOT IN ('grammar', 'reading', 'translation') OR CHAR_LENGTH(TRIM(passage)) > 0
    );
