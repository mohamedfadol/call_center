
-- CreateTable
CREATE TABLE `sipagentextension` (
    `id` VARCHAR(36) NOT NULL,
    `organizationId` VARCHAR(36) NOT NULL,
    `userId` VARCHAR(36) NOT NULL,
    `sipConnectionId` VARCHAR(36) NOT NULL,
    `extension` VARCHAR(50) NOT NULL,
    `authUsername` VARCHAR(100) NOT NULL,
    `passwordEncrypted` TEXT NOT NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT TRUE,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `sipagentextension_organizationId_userId_key`
        (`organizationId`, `userId`),

    UNIQUE INDEX `sipagentextension_sipConnectionId_extension_key`
        (`sipConnectionId`, `extension`),

    INDEX `sipagentextension_organizationId_idx`
        (`organizationId`),

    INDEX `sipagentextension_userId_idx`
        (`userId`),

    INDEX `sipagentextension_sipConnectionId_idx`
        (`sipConnectionId`),

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `sipagentextension`
ADD CONSTRAINT `sipagentextension_organizationId_fkey`
FOREIGN KEY (`organizationId`)
REFERENCES `organization`(`id`)
ON DELETE CASCADE
ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sipagentextension`
ADD CONSTRAINT `sipagentextension_userId_fkey`
FOREIGN KEY (`userId`)
REFERENCES `user`(`id`)
ON DELETE CASCADE
ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sipagentextension`
ADD CONSTRAINT `sipagentextension_sipConnectionId_fkey`
FOREIGN KEY (`sipConnectionId`)
REFERENCES `sipconnection`(`id`)
ON DELETE CASCADE
ON UPDATE CASCADE;
