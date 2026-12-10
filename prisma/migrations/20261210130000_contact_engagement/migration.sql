ALTER TABLE `contact` ADD COLUMN `marketingConsent` ENUM('UNKNOWN','OPTED_IN','OPTED_OUT') NOT NULL DEFAULT 'UNKNOWN', ADD COLUMN `marketingConsentAt` DATETIME(3) NULL;
CREATE TABLE `contactcrmactivity` (
 `id` VARCHAR(36) NOT NULL, `contactId` VARCHAR(36) NOT NULL, `actorId` VARCHAR(36) NOT NULL, `kind` VARCHAR(50) NOT NULL, `detail` TEXT NOT NULL, `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 PRIMARY KEY (`id`), INDEX `contactcrmactivity_contactId_createdAt_idx` (`contactId`,`createdAt`),
 CONSTRAINT `contactcrmactivity_contactId_fkey` FOREIGN KEY (`contactId`) REFERENCES `contact`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
