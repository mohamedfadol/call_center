ALTER TABLE `organizationsubscription` ADD COLUMN `currentOrganizationId` VARCHAR(36) NULL;
UPDATE `organizationsubscription` SET `currentOrganizationId` = `organizationId` WHERE `status` NOT IN ('CANCELED','EXPIRED');
ALTER TABLE `organizationsubscription` ADD UNIQUE INDEX `subscription_current_org_uq` (`currentOrganizationId`), ADD CONSTRAINT `subscription_current_org_ck` CHECK ((`status` IN ('CANCELED','EXPIRED') AND `currentOrganizationId` IS NULL) OR (`status` NOT IN ('CANCELED','EXPIRED') AND `currentOrganizationId` IS NOT NULL AND `currentOrganizationId` = `organizationId`));
