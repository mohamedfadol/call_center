CREATE TABLE `platformsession` (
    `id` VARCHAR(36) NOT NULL,
    `platformUserId` VARCHAR(36) NOT NULL,
    `ipAddress` VARCHAR(64) NULL,
    `userAgent` VARCHAR(500) NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `revokedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `platformsession_platformUserId_revokedAt_idx`
        (`platformUserId`, `revokedAt`),

    INDEX `platformsession_expiresAt_idx`
        (`expiresAt`),

    PRIMARY KEY (`id`),

    CONSTRAINT `platformsession_platformUserId_fkey`
        FOREIGN KEY (`platformUserId`)
        REFERENCES `platformuser` (`id`)
        ON DELETE CASCADE
        ON UPDATE CASCADE

) DEFAULT CHARACTER SET utf8mb4
COLLATE utf8mb4_unicode_ci;


CREATE TABLE `platformpermission` (
    `id` VARCHAR(36) NOT NULL,
    `code` VARCHAR(100) NOT NULL,
    `name` VARCHAR(150) NOT NULL,
    `description` VARCHAR(500) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `platformpermission_code_key`
        (`code`),

    PRIMARY KEY (`id`)

) DEFAULT CHARACTER SET utf8mb4
COLLATE utf8mb4_unicode_ci;


CREATE TABLE `platformrolepermission` (
    `role` ENUM(
        'OWNER',
        'ADMIN',
        'SUPPORT',
        'BILLING'
    ) NOT NULL,

    `permissionId` VARCHAR(36) NOT NULL,

    INDEX `platformrolepermission_permissionId_idx`
        (`permissionId`),

    PRIMARY KEY (`role`, `permissionId`),

    CONSTRAINT `platformrolepermission_permissionId_fkey`
        FOREIGN KEY (`permissionId`)
        REFERENCES `platformpermission` (`id`)
        ON DELETE CASCADE
        ON UPDATE CASCADE

) DEFAULT CHARACTER SET utf8mb4
COLLATE utf8mb4_unicode_ci;