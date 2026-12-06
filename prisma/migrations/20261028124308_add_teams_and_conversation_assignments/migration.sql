CREATE TABLE `SupportTeam` (
    `id` VARCHAR(36) NOT NULL,
    `organizationId` VARCHAR(36) NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `description` TEXT NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT TRUE,

    INDEX `SupportTeam_organizationId_idx` (`organizationId`),
    INDEX `SupportTeam_organizationId_id_idx` (`organizationId`, `id`),

    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;


CREATE TABLE `SupportTeamMember` (
    `id` VARCHAR(36) NOT NULL,
    `teamId` VARCHAR(36) NOT NULL,
    `userId` VARCHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `SupportTeamMember_teamId_userId_key` (`teamId`, `userId`),
    INDEX `SupportTeamMember_userId_idx` (`userId`),

    PRIMARY KEY (`id`),

    CONSTRAINT `SupportTeamMember_teamId_fkey`
        FOREIGN KEY (`teamId`)
        REFERENCES `SupportTeam` (`id`)
        ON DELETE CASCADE
        ON UPDATE CASCADE

) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;


CREATE TABLE `ConversationAssignment` (
    `id` VARCHAR(36) NOT NULL,
    `organizationId` VARCHAR(36) NOT NULL,
    `conversationId` VARCHAR(36) NOT NULL,
    `teamId` VARCHAR(36) NULL,
    `agentId` VARCHAR(36) NULL,

    INDEX `ConversationAssignment_organizationId_conversationId_idx`
        (`organizationId`, `conversationId`),

    INDEX `ConversationAssignment_organizationId_teamId_idx`
        (`organizationId`, `teamId`),

    INDEX `ConversationAssignment_organizationId_agentId_idx`
        (`organizationId`, `agentId`),

    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;


CREATE TABLE `ConversationAssignmentEvent` (
    `id` VARCHAR(36) NOT NULL,
    `organizationId` VARCHAR(36) NOT NULL,
    `conversationId` VARCHAR(36) NOT NULL,
    `actorId` VARCHAR(36) NOT NULL,
    `fromTeamId` VARCHAR(36) NULL,
    `fromAgentId` VARCHAR(36) NULL,
    `toTeamId` VARCHAR(36) NULL,
    `toAgentId` VARCHAR(36) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `AssignmentEvent_org_conv_created_idx`
    (`organizationId`, `conversationId`, `createdAt`),

    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
