CREATE TABLE `crmsettings` (
 `organizationId` VARCHAR(36) NOT NULL,
 `requireTeamForOwner` BOOLEAN NOT NULL,
 `ownershipHistoryPageSize` INTEGER NOT NULL,
 `revision` INTEGER NOT NULL DEFAULT 1,
 `updatedAt` DATETIME(3) NOT NULL,
 PRIMARY KEY (`organizationId`),
 CONSTRAINT `crmsettings_organizationId_fkey` FOREIGN KEY (`organizationId`) REFERENCES `organization` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
