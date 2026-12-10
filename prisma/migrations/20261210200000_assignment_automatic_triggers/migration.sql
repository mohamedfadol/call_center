CREATE TABLE `contactassignmentenginesettings` (
 `organizationId` VARCHAR(36) NOT NULL PRIMARY KEY, `enabled` BOOLEAN NOT NULL,
 `actorId` VARCHAR(36) NOT NULL, `maxAttempts` INT NOT NULL, `retrySeconds` INT NOT NULL,
 `initialDelaySeconds` INT NOT NULL, `revision` INT NOT NULL DEFAULT 1, `updatedAt` DATETIME(3) NOT NULL
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `contactassignmentexecution` ADD COLUMN `attempts` INT NOT NULL DEFAULT 0,
 ADD COLUMN `nextAttemptAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), ADD COLUMN `automatic` BOOLEAN NOT NULL DEFAULT FALSE,
 ADD INDEX `contactassignmentexecution_status_nextAttemptAt_idx` (`status`, `nextAttemptAt`);
CREATE TRIGGER `contact_assignment_after_insert` AFTER INSERT ON `contact` FOR EACH ROW
 INSERT INTO `contactassignmentexecution` (`id`,`organizationId`,`contactId`,`actorId`,`status`,`automatic`,`nextAttemptAt`,`createdAt`,`updatedAt`)
 SELECT UUID(),NEW.organizationId,NEW.id,s.actorId,'PENDING',TRUE,DATE_ADD(CURRENT_TIMESTAMP(3),INTERVAL s.initialDelaySeconds SECOND),CURRENT_TIMESTAMP(3),CURRENT_TIMESTAMP(3)
 FROM `contactassignmentenginesettings` s JOIN `user` u ON u.id=s.actorId AND u.organizationId=s.organizationId AND u.status='ACTIVE'
 WHERE s.organizationId=NEW.organizationId AND s.enabled=TRUE;
