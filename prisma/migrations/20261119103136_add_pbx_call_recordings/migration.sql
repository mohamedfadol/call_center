-- Only PBX call ownership and recording storage changes.
-- PRECONDITION: pbx_calls is empty. If not, backfill organizationId
-- from a verified organization mapping before enforcing NOT NULL.

ALTER TABLE `pbx_calls`
    ADD COLUMN `organizationId` VARCHAR(36) NOT NULL;

CREATE TABLE `pbx_call_recordings` (
    `id` VARCHAR(36) NOT NULL,
    `organizationId` VARCHAR(36) NOT NULL,
    `pbxCallId` VARCHAR(36) NOT NULL,
    `provider` VARCHAR(30) NOT NULL DEFAULT 'GRANDSTREAM',
    `providerRecordingId` VARCHAR(191) NULL,
    `cdrId` VARCHAR(191) NULL,
    `fileName` VARCHAR(255) NULL,
    `storageKey` VARCHAR(1024) NULL,
    `mimeType` VARCHAR(100) NULL,
    `durationSeconds` INTEGER NULL,
    `fileSizeBytes` BIGINT NULL,
    `status` ENUM('PENDING', 'AVAILABLE', 'MISSING', 'FAILED') NOT NULL DEFAULT 'PENDING',
    `recordedAt` DATETIME(3) NULL,
    `lastSyncedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    INDEX `pbx_call_recordings_organizationId_recordedAt_idx` (`organizationId`, `recordedAt`),
    INDEX `pbx_call_recordings_organizationId_status_idx` (`organizationId`, `status`),
    INDEX `pbx_call_recordings_pbxCallId_idx` (`pbxCallId`),
    INDEX `pbx_call_recordings_cdrId_idx` (`cdrId`),
    UNIQUE INDEX `pbx_call_recordings_provider_providerRecordingId_key` (`provider`, `providerRecordingId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `pbx_calls`
    ADD CONSTRAINT `pbx_calls_organizationId_fkey`
    FOREIGN KEY (`organizationId`) REFERENCES `organization`(`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `pbx_call_recordings`
    ADD CONSTRAINT `pbx_call_recordings_pbxCallId_fkey`
    FOREIGN KEY (`pbxCallId`) REFERENCES `pbx_calls`(`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `pbx_call_recordings`
    ADD CONSTRAINT `pbx_call_recordings_organizationId_fkey`
    FOREIGN KEY (`organizationId`) REFERENCES `organization`(`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE;
