-- CreateTable
CREATE TABLE `auth_session` (
    `id` VARCHAR(36) NOT NULL,
    `organizationId` VARCHAR(36) NOT NULL,
    `userId` VARCHAR(36) NOT NULL,
    `refreshTokenHash` VARCHAR(64) NOT NULL,
    `previousRefreshTokenHash` VARCHAR(64) NULL,
    `rotatedAt` DATETIME(3) NULL,
    `platform` ENUM('IOS', 'ANDROID', 'WEB') NOT NULL,
    `deviceId` VARCHAR(128) NOT NULL,
    `deviceName` VARCHAR(191) NULL,
    `appVersion` VARCHAR(32) NULL,
    `ipAddress` VARCHAR(64) NULL,
    `userAgent` VARCHAR(512) NULL,
    `lastUsedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `expiresAt` DATETIME(3) NOT NULL,
    `revokedAt` DATETIME(3) NULL,
    `revokedReason` VARCHAR(40) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `auth_session_refreshTokenHash_key`(`refreshTokenHash`),
    UNIQUE INDEX `auth_session_previousRefreshTokenHash_key`(`previousRefreshTokenHash`),
    INDEX `auth_session_userId_revokedAt_idx`(`userId`, `revokedAt`),
    INDEX `auth_session_userId_deviceId_idx`(`userId`, `deviceId`),
    INDEX `auth_session_organizationId_idx`(`organizationId`),
    INDEX `auth_session_expiresAt_idx`(`expiresAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `auth_session` ADD CONSTRAINT `auth_session_organizationId_fkey` FOREIGN KEY (`organizationId`) REFERENCES `organization`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `auth_session` ADD CONSTRAINT `auth_session_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

