
-- CreateTable
CREATE TABLE `pbxringgroup` (
    `id` VARCHAR(36) NOT NULL,
    `organizationId` VARCHAR(36) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `extension` VARCHAR(20) NOT NULL,
    `strategy` VARCHAR(30) NOT NULL DEFAULT 'ring_all',
    `ringTimeout` INTEGER NOT NULL DEFAULT 30,
    `enabled` BOOLEAN NOT NULL DEFAULT true,
    `pbxConfigured` BOOLEAN NOT NULL DEFAULT false,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    UNIQUE INDEX `pbxringgroup_organizationId_extension_key` (`organizationId`, `extension`),
    INDEX `pbxringgroup_organizationId_enabled_idx` (`organizationId`, `enabled`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `pbxringgroupmember` (
    `id` VARCHAR(36) NOT NULL,
    `ringGroupId` VARCHAR(36) NOT NULL,
    `userId` VARCHAR(36) NOT NULL,
    `extension` VARCHAR(20) NOT NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE INDEX `pbxringgroupmember_ringGroupId_userId_key` (`ringGroupId`, `userId`),
    INDEX `pbxringgroupmember_ringGroupId_enabled_idx` (`ringGroupId`, `enabled`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `pbxringgroupmember`
ADD CONSTRAINT `pbxringgroupmember_ringGroupId_fkey`
FOREIGN KEY (`ringGroupId`)
REFERENCES `pbxringgroup`(`id`)
ON DELETE CASCADE
ON UPDATE CASCADE;

ALTER TABLE `team` ADD COLUMN `isActive` BOOLEAN NOT NULL DEFAULT TRUE;
