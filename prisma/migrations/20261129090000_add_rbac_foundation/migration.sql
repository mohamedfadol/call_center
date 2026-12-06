-- Add only RBAC foundation and the required tenant-scoped user key.
CREATE UNIQUE INDEX `rbac_user_org_id_uq` ON `user` (`organizationId`, `id`);
CREATE TABLE `role` (
 `id` VARCHAR(36) NOT NULL, `organizationId` VARCHAR(36) NOT NULL,
 `name` VARCHAR(100) NOT NULL, `description` VARCHAR(255) NULL,
 `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), `updatedAt` DATETIME(3) NOT NULL,
 PRIMARY KEY (`id`), UNIQUE KEY `rbac_role_org_name_uq` (`organizationId`,`name`),
 UNIQUE KEY `rbac_role_org_id_uq` (`organizationId`,`id`),
 CONSTRAINT `role_organizationId_fkey` FOREIGN KEY (`organizationId`) REFERENCES `organization` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `permission` (
 `id` VARCHAR(36) NOT NULL, `key` VARCHAR(120) NOT NULL, `description` VARCHAR(255) NOT NULL,
 PRIMARY KEY (`id`), UNIQUE KEY `permission_key_key` (`key`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `rolepermission` (
 `roleId` VARCHAR(36) NOT NULL, `permissionId` VARCHAR(36) NOT NULL,
 PRIMARY KEY (`roleId`,`permissionId`), KEY `rolepermission_permissionId_idx` (`permissionId`),
 CONSTRAINT `rolepermission_roleId_fkey` FOREIGN KEY (`roleId`) REFERENCES `role` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT `rolepermission_permissionId_fkey` FOREIGN KEY (`permissionId`) REFERENCES `permission` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `userroleassignment` (
 `organizationId` VARCHAR(36) NOT NULL, `userId` VARCHAR(36) NOT NULL, `roleId` VARCHAR(36) NOT NULL,
 `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 PRIMARY KEY (`organizationId`,`userId`,`roleId`), KEY `userroleassignment_organizationId_roleId_idx` (`organizationId`,`roleId`),
 CONSTRAINT `rbac_assignment_user_fk` FOREIGN KEY (`organizationId`,`userId`) REFERENCES `user` (`organizationId`,`id`) ON DELETE CASCADE ON UPDATE RESTRICT,
 CONSTRAINT `rbac_assignment_role_fk` FOREIGN KEY (`organizationId`,`roleId`) REFERENCES `role` (`organizationId`,`id`) ON DELETE CASCADE ON UPDATE RESTRICT
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `permissionauditlog` (
 `id` VARCHAR(36) NOT NULL, `organizationId` VARCHAR(36) NOT NULL, `actorUserId` VARCHAR(36) NOT NULL,
 `action` VARCHAR(100) NOT NULL, `targetId` VARCHAR(36) NULL, `details` JSON NULL,
 `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), PRIMARY KEY (`id`),
 KEY `permissionauditlog_organizationId_createdAt_idx` (`organizationId`,`createdAt`),
 CONSTRAINT `permissionauditlog_organizationId_fkey` FOREIGN KEY (`organizationId`) REFERENCES `organization` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
