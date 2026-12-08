CREATE TABLE `platformrole` (
 `id` VARCHAR(36) NOT NULL, `code` VARCHAR(100) NOT NULL, `name` VARCHAR(150) NOT NULL,
 `description` VARCHAR(500) NULL, `isSystem` BOOLEAN NOT NULL DEFAULT false, `active` BOOLEAN NOT NULL DEFAULT true,
 `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), `updatedAt` DATETIME(3) NOT NULL,
 PRIMARY KEY (`id`), UNIQUE INDEX `platformrole_code_key` (`code`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `platformuserrole` (
 `userId` VARCHAR(36) NOT NULL, `roleId` VARCHAR(36) NOT NULL, `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 PRIMARY KEY (`userId`,`roleId`), INDEX `platformuserrole_roleId_idx` (`roleId`),
 CONSTRAINT `platformuserrole_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `platformuser` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT `platformuserrole_roleId_fkey` FOREIGN KEY (`roleId`) REFERENCES `platformrole` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `platformdynamicrolepermission` (
 `roleId` VARCHAR(36) NOT NULL, `permissionId` VARCHAR(36) NOT NULL,
 PRIMARY KEY (`roleId`,`permissionId`), INDEX `platformdynamicrolepermission_permissionId_idx` (`permissionId`),
 CONSTRAINT `platformdynamicrolepermission_roleId_fkey` FOREIGN KEY (`roleId`) REFERENCES `platformrole` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT `platformdynamicrolepermission_permissionId_fkey` FOREIGN KEY (`permissionId`) REFERENCES `platformpermission` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
INSERT INTO `platformrole` (`id`,`code`,`name`,`isSystem`,`updatedAt`) VALUES
 (UUID(),'OWNER','Owner',true,NOW(3)),(UUID(),'ADMIN','Admin',true,NOW(3)),(UUID(),'SUPPORT','Support',true,NOW(3)),(UUID(),'BILLING','Billing',true,NOW(3));
INSERT INTO `platformuserrole` (`userId`,`roleId`) SELECT u.id,r.id FROM `platformuser` u JOIN `platformrole` r ON r.code=u.role;
INSERT INTO `platformdynamicrolepermission` (`roleId`,`permissionId`) SELECT r.id,p.permissionId FROM `platformrolepermission` p JOIN `platformrole` r ON r.code=p.role;
