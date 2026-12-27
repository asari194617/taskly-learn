-- External Taskly Auth subject only. Never persist a learner's submitted text.
CREATE TABLE question_progress (
    user_id BIGINT UNSIGNED NOT NULL,
    question_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    last_correct BOOLEAN NOT NULL,
    correct_count INT UNSIGNED NOT NULL,
    PRIMARY KEY (user_id, question_id),
    CONSTRAINT fk_progress_question FOREIGN KEY (question_id) REFERENCES questions (id),
    CONSTRAINT chk_progress_user CHECK (user_id > 0),
    CONSTRAINT chk_progress_last CHECK (last_correct IN (0, 1) AND last_correct <= correct_count)
) ENGINE=InnoDB;

CREATE TABLE question_daily (
    user_id BIGINT UNSIGNED NOT NULL,
    question_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    epoch_day INT UNSIGNED NOT NULL COMMENT 'Days since 1970-01-01 on the JST calendar',
    attempt_count INT UNSIGNED NOT NULL,
    PRIMARY KEY (user_id, question_id, epoch_day),
    CONSTRAINT fk_daily_progress FOREIGN KEY (user_id, question_id)
        REFERENCES question_progress (user_id, question_id) ON DELETE CASCADE,
    CONSTRAINT chk_daily_day CHECK (epoch_day <= 99999999),
    CONSTRAINT chk_daily_attempts CHECK (attempt_count > 0)
) ENGINE=InnoDB;

CREATE TABLE learn_sessions (
    id_hash BINARY(32) NOT NULL,
    encrypted_tokens BLOB NOT NULL,
    expires_at DATETIME(6) NOT NULL,
    PRIMARY KEY (id_hash),
    KEY idx_learn_sessions_expires (expires_at)
) ENGINE=InnoDB;
