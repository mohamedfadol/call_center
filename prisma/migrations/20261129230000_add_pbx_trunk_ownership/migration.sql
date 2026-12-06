CREATE TABLE `pbxtrunk` (
  `id` VARCHAR(36) NOT NULL,
  `organizationId` VARCHAR(36) NOT NULL,
  `pbxServerKey` VARCHAR(100) NOT NULL,
  `externalTrunkId` VARCHAR(50) NOT NULL,
  `name` VARCHAR(100) NOT NULL,
  `enabled` BOOLEAN NOT NULL DEFAULT true,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `pbxtrunk_server_external_uq` (`pbxServerKey`, `externalTrunkId`),
  UNIQUE INDEX `pbxtrunk_server_name_uq` (`pbxServerKey`, `name`),
  INDEX `pbxtrunk_org_idx` (`organizationId`),
  CONSTRAINT `pbxtrunk_org_fk` FOREIGN KEY (`organizationId`) REFERENCES `organization` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
