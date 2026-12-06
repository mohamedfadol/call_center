ALTER TABLE `pbxtrunk`
  ADD COLUMN `trunkType` ENUM('SIP','ANALOG') NOT NULL DEFAULT 'SIP',
  DROP INDEX `pbxtrunk_server_external_uq`,
  ADD UNIQUE INDEX `pbxtrunk_server_external_uq` (`pbxServerKey`, `trunkType`, `externalTrunkId`);
