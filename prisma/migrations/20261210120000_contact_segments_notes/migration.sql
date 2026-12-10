CREATE TABLE `contactsegment` (
 `id` VARCHAR(36) NOT NULL, `organizationId` VARCHAR(36) NOT NULL, `name` VARCHAR(100) NOT NULL, `rules` JSON NOT NULL,
 `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), `updatedAt` DATETIME(3) NOT NULL,
 PRIMARY KEY (`id`), UNIQUE INDEX `contactsegment_organizationId_name_key` (`organizationId`,`name`),
 CONSTRAINT `contactsegment_organizationId_fkey` FOREIGN KEY (`organizationId`) REFERENCES `organization`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `contactcrmnote` (
 `id` VARCHAR(36) NOT NULL, `contactId` VARCHAR(36) NOT NULL, `authorId` VARCHAR(36) NOT NULL, `body` TEXT NOT NULL,
 `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), `updatedAt` DATETIME(3) NOT NULL,
 PRIMARY KEY (`id`), INDEX `contactcrmnote_contactId_createdAt_idx` (`contactId`,`createdAt`),
 CONSTRAINT `contactcrmnote_contactId_fkey` FOREIGN KEY (`contactId`) REFERENCES `contact`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
