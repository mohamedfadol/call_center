-- CreateTable
CREATE TABLE `agent_presence` (
    `id` VARCHAR(36) NOT NULL,
    `organizationId` VARCHAR(36) NOT NULL,
    `userId` VARCHAR(36) NOT NULL,
    `availability` ENUM('AVAILABLE', 'BUSY', 'AWAY') NOT NULL DEFAULT 'AVAILABLE',
    `updatedById` VARCHAR(36) NULL, 
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `agent_presence_organizationId_availability_idx`(`organizationId`, `availability`),
    UNIQUE INDEX `agent_presence_organizationId_userId_key`(`organizationId`, `userId`),

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;


-- CreateTable
CREATE TABLE `agent_presence_events` (
    `id` VARCHAR(36) NOT NULL,
    `organizationId` VARCHAR(36) NOT NULL,
    `userId` VARCHAR(36) NOT NULL,
    `actorId` VARCHAR(36) NULL,
    `fromStatus` ENUM('AVAILABLE', 'BUSY', 'AWAY') NULL,
    `toStatus` ENUM('AVAILABLE', 'BUSY', 'AWAY') NOT NULL,
    `reason` VARCHAR(500) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX `agent_presence_events_organizationId_userId_createdAt_idx` (`organizationId`, `userId`, `createdAt`),

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;