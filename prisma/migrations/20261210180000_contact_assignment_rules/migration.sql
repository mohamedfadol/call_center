CREATE TABLE `contactassignmentrule` (
 `id` VARCHAR(36) NOT NULL, `organizationId` VARCHAR(36) NOT NULL,
 `name` VARCHAR(150) NOT NULL, `priority` INTEGER NOT NULL,
 `active` BOOLEAN NOT NULL DEFAULT false, `archived` BOOLEAN NOT NULL DEFAULT false,
 `configuration` JSON NOT NULL, `revision` INTEGER NOT NULL DEFAULT 1,
 `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), `updatedAt` DATETIME(3) NOT NULL,
 PRIMARY KEY (`id`), INDEX `contactassignmentrule_org_state_priority_idx` (`organizationId`,`archived`,`active`,`priority`),
 CONSTRAINT `contactassignmentrule_org_fk` FOREIGN KEY (`organizationId`) REFERENCES `organization` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
