ALTER TABLE units
    ADD COLUMN vocabulary JSON,
    ADD CONSTRAINT chk_units_vocabulary CHECK (
        vocabulary IS NULL OR JSON_TYPE(vocabulary) = 'ARRAY'
    );
