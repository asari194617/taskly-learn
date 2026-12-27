-- Short-lived receipts contain no submitted text or answer fingerprint.
CREATE TABLE question_attempts (
    user_id BIGINT UNSIGNED NOT NULL,
    question_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    attempt_id BINARY(16) NOT NULL,
    correct BOOLEAN NOT NULL,
    method VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    created_at DATETIME(6) NOT NULL,
    PRIMARY KEY (user_id, question_id, attempt_id),
    KEY idx_question_attempts_created (created_at),
    CONSTRAINT fk_attempts_progress FOREIGN KEY (user_id, question_id)
        REFERENCES question_progress (user_id, question_id) ON DELETE CASCADE,
    CONSTRAINT chk_attempts_correct CHECK (correct IN (0, 1)),
    CONSTRAINT chk_attempts_method CHECK (method IN ('exact', 'alternative', 'reject', 'ai'))
) ENGINE=InnoDB;
