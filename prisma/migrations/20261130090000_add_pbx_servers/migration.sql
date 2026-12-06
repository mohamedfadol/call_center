CREATE TABLE `pbxserver` (
 `id` VARCHAR(36) NOT NULL, `code` VARCHAR(100) NOT NULL, `name` VARCHAR(100) NOT NULL,
 `host` VARCHAR(45) NOT NULL, `port` INTEGER NOT NULL, `username` VARCHAR(100) NOT NULL,
 `passwordEncrypted` TEXT NOT NULL, `enabled` BOOLEAN NOT NULL DEFAULT false,
 `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), `updatedAt` DATETIME(3) NOT NULL,
 PRIMARY KEY (`id`), UNIQUE INDEX `pbxserver_code_uq` (`code`), UNIQUE INDEX `pbxserver_endpoint_uq` (`host`,`port`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `pbxtrunk` ADD COLUMN `pbxServerId` VARCHAR(36) NULL,
 ADD INDEX `pbxtrunk_server_idx` (`pbxServerId`),
 ADD CONSTRAINT `pbxtrunk_server_fk` FOREIGN KEY (`pbxServerId`) REFERENCES `pbxserver` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
