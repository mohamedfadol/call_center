-- Bevatel PBX inbound/outbound routing migration
-- Only new routing tables and their foreign keys.
-- Apply only if these tables do not already exist.


-- CreateTable: pbxphonenumber
CREATE TABLE `pbxphonenumber` (
    `id` VARCHAR(36) NOT NULL,
    `organizationId` VARCHAR(36) NOT NULL,
    `phoneNumber` VARCHAR(20) NOT NULL,
    `ringGroupId` VARCHAR(36) NOT NULL,
    `trunkKey` VARCHAR(100) NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT true,
    `version` INTEGER NOT NULL DEFAULT 1,
    `syncStatus` ENUM('PENDING', 'PROCESSING', 'SYNCED', 'MANUAL_REQUIRED', 'FAILED') NOT NULL DEFAULT 'PENDING',
    `lastSyncedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `pbxphonenumber_phoneNumber_key`(`phoneNumber`),
    INDEX `pbxphonenumber_organizationId_ringGroupId_idx`(`organizationId`, `ringGroupId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable: pbxconfigjob
CREATE TABLE `pbxconfigjob` (
    `id` VARCHAR(36) NOT NULL,
    `organizationId` VARCHAR(36) NOT NULL,
    `phoneNumberId` VARCHAR(36) NOT NULL,
    `version` INTEGER NOT NULL,
    `status` ENUM('PENDING', 'PROCESSING', 'SYNCED', 'MANUAL_REQUIRED', 'FAILED') NOT NULL DEFAULT 'PENDING',
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `errorMessage` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `pbxconfigjob_status_createdAt_idx`(`status`, `createdAt`),
    UNIQUE INDEX `pbxconfigjob_phoneNumberId_version_key`(`phoneNumberId`, `version`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable: pbxoutboundroute
CREATE TABLE `pbxoutboundroute` (
    `id` VARCHAR(36) NOT NULL,
    `organizationId` VARCHAR(36) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `dialPattern` VARCHAR(100) NOT NULL,
    `trunkKey` VARCHAR(100) NOT NULL,
    `stripDigits` INTEGER NOT NULL DEFAULT 0,
    `prependDigits` VARCHAR(30) NOT NULL DEFAULT '',
    `callerId` VARCHAR(30) NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT true,
    `priority` INTEGER NOT NULL DEFAULT 100,
    `version` INTEGER NOT NULL DEFAULT 1,
    `syncStatus` ENUM('PENDING', 'PROCESSING', 'SYNCED', 'MANUAL_REQUIRED', 'FAILED') NOT NULL DEFAULT 'PENDING',
    `lastSyncedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `pbxoutboundroute_organizationId_enabled_priority_idx`(`organizationId`, `enabled`, `priority`),
    UNIQUE INDEX `pbxoutboundroute_organizationId_name_key`(`organizationId`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable: pbxoutboundconfigjob
CREATE TABLE `pbxoutboundconfigjob` (
    `id` VARCHAR(36) NOT NULL,
    `organizationId` VARCHAR(36) NOT NULL,
    `routeId` VARCHAR(36) NOT NULL,
    `version` INTEGER NOT NULL,
    `status` ENUM('PENDING', 'PROCESSING', 'SYNCED', 'MANUAL_REQUIRED', 'FAILED') NOT NULL DEFAULT 'PENDING',
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `errorMessage` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `pbxoutboundconfigjob_status_createdAt_idx`(`status`, `createdAt`),
    UNIQUE INDEX `pbxoutboundconfigjob_routeId_version_key`(`routeId`, `version`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `pbxphonenumber` ADD CONSTRAINT `pbxphonenumber_organizationId_fkey` FOREIGN KEY (`organizationId`) REFERENCES `organization`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `pbxphonenumber` ADD CONSTRAINT `pbxphonenumber_ringGroupId_fkey` FOREIGN KEY (`ringGroupId`) REFERENCES `pbxringgroup`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `pbxconfigjob` ADD CONSTRAINT `pbxconfigjob_organizationId_fkey` FOREIGN KEY (`organizationId`) REFERENCES `organization`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `pbxconfigjob` ADD CONSTRAINT `pbxconfigjob_phoneNumberId_fkey` FOREIGN KEY (`phoneNumberId`) REFERENCES `pbxphonenumber`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `pbxoutboundroute` ADD CONSTRAINT `pbxoutboundroute_organizationId_fkey` FOREIGN KEY (`organizationId`) REFERENCES `organization`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `pbxoutboundconfigjob` ADD CONSTRAINT `pbxoutboundconfigjob_organizationId_fkey` FOREIGN KEY (`organizationId`) REFERENCES `organization`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `pbxoutboundconfigjob` ADD CONSTRAINT `pbxoutboundconfigjob_routeId_fkey` FOREIGN KEY (`routeId`) REFERENCES `pbxoutboundroute`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
