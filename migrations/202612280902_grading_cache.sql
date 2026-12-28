CREATE TABLE grading_cache (
    fingerprint BINARY(32) NOT NULL,
    correct BOOLEAN NOT NULL,
    created_at DATETIME(6) NOT NULL,
    PRIMARY KEY (fingerprint),
    KEY idx_grading_cache_created (created_at),
    CONSTRAINT chk_grading_cache_correct CHECK (correct IN (0, 1))
) ENGINE=InnoDB;
