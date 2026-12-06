ALTER TABLE `pbx_calls`
    ADD COLUMN `direction` ENUM('INTERNAL', 'INBOUND', 'OUTBOUND', 'UNKNOWN') NOT NULL DEFAULT 'UNKNOWN',
    ADD COLUMN `durationSeconds` INTEGER NULL,
    ADD COLUMN `hangupCause` VARCHAR(100) NULL,
    ADD COLUMN `recordingUrl` VARCHAR(2048) NULL,
    ADD COLUMN `ringingAt` DATETIME(3) NULL,
    ADD COLUMN `talkSeconds` INTEGER NULL,
    MODIFY COLUMN `origin` ENUM('API', 'PBX') NOT NULL DEFAULT 'API';

CREATE INDEX `pbx_calls_origin_createdAt_idx`
    ON `pbx_calls` (`origin`, `createdAt`);

CREATE INDEX `pbx_calls_direction_createdAt_idx`
    ON `pbx_calls` (`direction`, `createdAt`);

CREATE UNIQUE INDEX `pbx_calls_provider_call_unique`
    ON `pbx_calls` (`provider`, `providerCallId`);
