CREATE TABLE `sipconnection` (
  `id` VARCHAR(36) NOT NULL,
  `organizationId` VARCHAR(36) NOT NULL,
  `name` VARCHAR(120) NOT NULL,
  `provider` VARCHAR(30) NOT NULL,
  `sipDomain` VARCHAR(255) NOT NULL,
  `websocketUrl` VARCHAR(500) NOT NULL,
  `extension` VARCHAR(50) NULL,
  `authUsername` VARCHAR(100) NULL,
  `sipPasswordEncrypted` TEXT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  INDEX `sipconnection_org_idx` (`organizationId`),
  CONSTRAINT `sipconnection_organization_fk` FOREIGN KEY (`organizationId`) REFERENCES `organization`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
