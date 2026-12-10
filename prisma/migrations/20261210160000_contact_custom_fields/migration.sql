CREATE TABLE `contactcustomfield` (
 `id` VARCHAR(36) NOT NULL, `organizationId` VARCHAR(36) NOT NULL, `fieldKey` VARCHAR(64) NOT NULL, `label` VARCHAR(100) NOT NULL, `kind` VARCHAR(20) NOT NULL, `options` JSON NOT NULL, `required` BOOLEAN NOT NULL DEFAULT false, `active` BOOLEAN NOT NULL DEFAULT true, `position` INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY (`id`), UNIQUE INDEX `contactcustomfield_organizationId_fieldKey_key` (`organizationId`,`fieldKey`), INDEX `contactcustomfield_organizationId_active_position_idx` (`organizationId`,`active`,`position`), CONSTRAINT `contactcustomfield_organizationId_fkey` FOREIGN KEY (`organizationId`) REFERENCES `organization` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `contactcustomfieldvalue` (
 `contactId` VARCHAR(36) NOT NULL, `fieldId` VARCHAR(36) NOT NULL, `value` JSON NOT NULL,
 PRIMARY KEY (`contactId`,`fieldId`), INDEX `contactcustomfieldvalue_fieldId_idx` (`fieldId`), CONSTRAINT `contactcustomfieldvalue_contactId_fkey` FOREIGN KEY (`contactId`) REFERENCES `contact` (`id`) ON DELETE CASCADE ON UPDATE CASCADE, CONSTRAINT `contactcustomfieldvalue_fieldId_fkey` FOREIGN KEY (`fieldId`) REFERENCES `contactcustomfield` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
