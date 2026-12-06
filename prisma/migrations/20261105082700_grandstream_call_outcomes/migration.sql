
-- Bevatel: Grandstream calls and related new tables
-- Existing foreign keys and indexes are managed by earlier migrations.

-- CreateTable
CREATE TABLE `conversationactivity` (
    `id` VARCHAR(191) NOT NULL,
    `conversationId` VARCHAR(36) NOT NULL,
    `type` VARCHAR(50) NOT NULL,
    `actorId` VARCHAR(191) NULL,
    `actorName` VARCHAR(191) NULL,
    `reason` TEXT NULL,
    `metadata` JSON NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `ConversationActivity_conversationId_createdAt_idx`(
        `conversationId`,
        `createdAt`
    ),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `channelprovider` (
    `id` VARCHAR(191) NOT NULL,
    `key` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `description` TEXT NULL,
    `category` ENUM(
        'BUSINESS_MESSAGING',
        'CALLS',
        'SMS',
        'EMAIL',
        'LIVE_CHAT'
    ) NOT NULL,
    `logoUrl` VARCHAR(191) NULL,
    `color` VARCHAR(20) NULL,
    `isEnabled` BOOLEAN NOT NULL DEFAULT true,
    `isPopular` BOOLEAN NOT NULL DEFAULT false,
    `isNew` BOOLEAN NOT NULL DEFAULT false,
    `isSupported` BOOLEAN NOT NULL DEFAULT false,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `configSchema` JSON NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `ChannelProvider_key_key`(`key`),
    INDEX `ChannelProvider_category_isEnabled_sortOrder_idx`(
        `category`,
        `isEnabled`,
        `sortOrder`
    ),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `pbx_calls` (
    `id` VARCHAR(36) NOT NULL,
    `provider` VARCHAR(30) NOT NULL DEFAULT 'GRANDSTREAM',
    `caller` VARCHAR(30) NOT NULL,
    `callee` VARCHAR(50) NOT NULL,
    `status` ENUM(
        'REQUESTED',
        'INITIATED',
        'RINGING',
        'ANSWERED',
        'ENDED',
        'FAILED',
        'NO_ANSWER',
        'CANCELLED'
    ) NOT NULL DEFAULT 'REQUESTED',
    `initiatedById` VARCHAR(191) NULL,
    `providerCallId` VARCHAR(191) NULL,
    `failureReason` TEXT NULL,
    `requestedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `initiatedAt` DATETIME(3) NULL,
    `answeredAt` DATETIME(3) NULL,
    `endedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `pbx_calls_caller_createdAt_idx`(
        `caller`,
        `createdAt`
    ),
    INDEX `pbx_calls_callee_createdAt_idx`(
        `callee`,
        `createdAt`
    ),
    INDEX `pbx_calls_status_createdAt_idx`(
        `status`,
        `createdAt`
    ),
    INDEX `pbx_calls_initiatedById_createdAt_idx`(
        `initiatedById`,
        `createdAt`
    ),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `conversationactivity`
    ADD CONSTRAINT `ConversationActivity_conversationId_fkey`
    FOREIGN KEY (`conversationId`)
    REFERENCES `conversation`(`id`)
    ON DELETE CASCADE   
    ON UPDATE CASCADE;  
    