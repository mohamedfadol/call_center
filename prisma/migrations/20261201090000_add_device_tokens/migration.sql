CREATE TABLE `devicetoken` (
 `id` VARCHAR(36) NOT NULL,
 `organizationId` VARCHAR(36) NOT NULL,
 `userId` VARCHAR(36) NOT NULL,
 `tokenHash` CHAR(64) NOT NULL,
 `token` TEXT NOT NULL,
 `expiresAt` DATETIME(3) NOT NULL,
 `updatedAt` DATETIME(3) NOT NULL,
 PRIMARY KEY (`id`), UNIQUE INDEX `devicetoken_tokenHash_key` (`tokenHash`),
 INDEX `devicetoken_organizationId_userId_expiresAt_idx` (`organizationId`,`userId`,`expiresAt`),
 CONSTRAINT `devicetoken_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `user` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT `devicetoken_organizationId_fkey` FOREIGN KEY (`organizationId`) REFERENCES `organization` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
