-- Advanced mode is a choice about the account, so it follows people between devices.
ALTER TABLE users ADD COLUMN advanced INTEGER NOT NULL DEFAULT 0;
