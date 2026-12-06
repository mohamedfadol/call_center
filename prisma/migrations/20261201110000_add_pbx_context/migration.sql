-- Add nullable PBX context without changing legacy unique keys.

ALTER TABLE `pbx_calls`
  ADD COLUMN `pbxServerId` VARCHAR(36) NULL,
  ADD INDEX `pbx_calls_context_idx` (`pbxServerId`),
  ADD CONSTRAINT `pbx_calls_context_fk` FOREIGN KEY (`pbxServerId`) REFERENCES `pbxserver` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `sipconnection`
  ADD COLUMN `pbxServerId` VARCHAR(36) NULL,
  ADD INDEX `sipconnection_context_idx` (`pbxServerId`),
  ADD CONSTRAINT `sipconnection_context_fk` FOREIGN KEY (`pbxServerId`) REFERENCES `pbxserver` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `pbxringgroup`
  ADD COLUMN `pbxServerId` VARCHAR(36) NULL,
  ADD INDEX `pbxringgroup_context_idx` (`pbxServerId`),
  ADD CONSTRAINT `pbxringgroup_context_fk` FOREIGN KEY (`pbxServerId`) REFERENCES `pbxserver` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `pbxphonenumber`
  ADD COLUMN `pbxTrunkId` VARCHAR(36) NULL,
  ADD INDEX `pbxphonenumber_context_idx` (`pbxTrunkId`),
  ADD CONSTRAINT `pbxphonenumber_context_fk` FOREIGN KEY (`pbxTrunkId`) REFERENCES `pbxtrunk` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
