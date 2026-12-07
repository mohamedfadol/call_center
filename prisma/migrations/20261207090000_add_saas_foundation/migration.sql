ALTER TABLE `organization`
ADD COLUMN `status`
ENUM('ACTIVE', 'PENDING', 'SUSPENDED', 'REJECTED')
NOT NULL DEFAULT 'ACTIVE';

CREATE INDEX `organization_status_idx`
ON `organization` (`status`);

ALTER TABLE `user`
MODIFY COLUMN `status`
ENUM('ACTIVE', 'SUSPENDED', 'PENDING')
NOT NULL DEFAULT 'ACTIVE';

ALTER TABLE `user`
ADD COLUMN `emailVerifiedAt` DATETIME(3) NULL;

CREATE TABLE `platformuser` (
    `id` VARCHAR(36) NOT NULL,
    `name` VARCHAR(150) NOT NULL,
    `email` VARCHAR(191) NOT NULL,
    `passwordHash` VARCHAR(255) NOT NULL,

    `role` ENUM(
        'OWNER',
        'ADMIN',
        'SUPPORT',
        'BILLING'
    ) NOT NULL DEFAULT 'SUPPORT',

    `status` ENUM(
        'ACTIVE',
        'SUSPENDED'
    ) NOT NULL DEFAULT 'ACTIVE',

    `lastLoginAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3)
        NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `platformuser_email_key` (`email`),
    INDEX `platformuser_status_idx` (`status`),

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4
COLLATE utf8mb4_unicode_ci;

CREATE TABLE `platformauditlog` (
    `id` VARCHAR(36) NOT NULL,
    `platformUserId` VARCHAR(36) NULL,

    `action` VARCHAR(100) NOT NULL,
    `entityType` VARCHAR(100) NOT NULL,
    `entityId` VARCHAR(36) NULL,

    `metadata` JSON NULL,

    `createdAt` DATETIME(3)
        NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `platformauditlog_platformUserId_createdAt_idx`
        (`platformUserId`, `createdAt`),

    INDEX `platformauditlog_entityType_entityId_idx`
        (`entityType`, `entityId`),

    PRIMARY KEY (`id`),

    CONSTRAINT `platformauditlog_platformUserId_fkey`
        FOREIGN KEY (`platformUserId`)
        REFERENCES `platformuser` (`id`)
        ON DELETE SET NULL
        ON UPDATE CASCADE

) DEFAULT CHARACTER SET utf8mb4
COLLATE utf8mb4_unicode_ci;