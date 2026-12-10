CREATE TABLE `contactownership` (
 `contactId` VARCHAR(36) NOT NULL,
 `organizationId` VARCHAR(36) NOT NULL,
 `ownerId` VARCHAR(36) NULL,
 `teamId` VARCHAR(36) NULL,
 `updatedAt` DATETIME(3) NOT NULL,
 PRIMARY KEY (`contactId`),
 INDEX `contactownership_organizationId_ownerId_idx` (`organizationId`,`ownerId`),
 INDEX `contactownership_organizationId_teamId_idx` (`organizationId`,`teamId`),
 CONSTRAINT `contactownership_contactId_fkey` FOREIGN KEY (`contactId`) REFERENCES `contact` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
