-- CreateTable
CREATE TABLE `campaign` (
    `id` VARCHAR(36) NOT NULL,
    `organizationId` VARCHAR(36) NOT NULL,
    `channelAccountId` VARCHAR(36) NOT NULL,
    `createdByUserId` VARCHAR(36) NOT NULL,
    `audienceLabelId` VARCHAR(36) NULL,
    `title` VARCHAR(191) NOT NULL,
    `channel` ENUM('WHATSAPP', 'FACEBOOK', 'INSTAGRAM', 'SMS', 'EMAIL', 'WEBCHAT', 'PHONE') NOT NULL DEFAULT 'WHATSAPP',
    `audienceType` ENUM('ALL_CONTACTS', 'LABEL') NOT NULL DEFAULT 'ALL_CONTACTS',
    `templateName` VARCHAR(191) NOT NULL,
    `templateLanguageCode` VARCHAR(191) NOT NULL DEFAULT 'en',
    `templateComponents` JSON NULL,
    `status` ENUM('DRAFT', 'SCHEDULED', 'RUNNING', 'COMPLETED', 'PAUSED', 'CANCELLED', 'FAILED') NOT NULL DEFAULT 'DRAFT',
    `scheduledAt` DATETIME(3) NULL,
    `startedAt` DATETIME(3) NULL,
    `completedAt` DATETIME(3) NULL,
    `totalRecipients` INTEGER NOT NULL DEFAULT 0,
    `queuedCount` INTEGER NOT NULL DEFAULT 0,
    `sentCount` INTEGER NOT NULL DEFAULT 0,
    `deliveredCount` INTEGER NOT NULL DEFAULT 0,
    `readCount` INTEGER NOT NULL DEFAULT 0,
    `failedCount` INTEGER NOT NULL DEFAULT 0,
    `skippedCount` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `Campaign_audienceLabelId_fkey`(`audienceLabelId` ASC),
    INDEX `Campaign_channelAccountId_idx`(`channelAccountId` ASC),
    INDEX `Campaign_organizationId_createdAt_idx`(`organizationId` ASC, `createdAt` ASC),
    INDEX `Campaign_organizationId_status_idx`(`organizationId` ASC, `status` ASC),
    INDEX `Campaign_scheduledAt_idx`(`scheduledAt` ASC),
    PRIMARY KEY (`id` ASC)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `campaignrecipient` (
    `id` VARCHAR(36) NOT NULL,
    `organizationId` VARCHAR(36) NOT NULL,
    `campaignId` VARCHAR(36) NOT NULL,
    `contactId` VARCHAR(36) NOT NULL,
    `recipientExternalId` VARCHAR(191) NOT NULL,
    `status` ENUM('QUEUED', 'SENDING', 'SENT', 'DELIVERED', 'READ', 'FAILED', 'SKIPPED') NOT NULL DEFAULT 'QUEUED',
    `externalMessageId` VARCHAR(191) NULL,
    `errorMessage` TEXT NULL,
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `sentAt` DATETIME(3) NULL,
    `deliveredAt` DATETIME(3) NULL,
    `readAt` DATETIME(3) NULL,
    `failedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `CampaignRecipient_campaignId_contactId_key`(`campaignId` ASC, `contactId` ASC),
    INDEX `CampaignRecipient_campaignId_status_idx`(`campaignId` ASC, `status` ASC),
    INDEX `CampaignRecipient_contactId_idx`(`contactId` ASC),
    UNIQUE INDEX `CampaignRecipient_organizationId_externalMessageId_key`(`organizationId` ASC, `externalMessageId` ASC),
    INDEX `CampaignRecipient_organizationId_idx`(`organizationId` ASC),
    PRIMARY KEY (`id` ASC)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `channelaccount` (
    `id` VARCHAR(36) NOT NULL,
    `organizationId` VARCHAR(36) NOT NULL,
    `channel` ENUM('WHATSAPP', 'FACEBOOK', 'INSTAGRAM', 'SMS', 'EMAIL', 'WEBCHAT', 'PHONE') NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `externalAccountId` VARCHAR(191) NULL,
    `phoneNumberId` VARCHAR(191) NULL,
    `pageId` VARCHAR(191) NULL,
    `instagramAccountId` VARCHAR(191) NULL,
    `accessToken` TEXT NOT NULL,
    `status` ENUM('ACTIVE', 'DISABLED') NOT NULL DEFAULT 'ACTIVE',
    `metadata` JSON NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `ChannelAccount_channel_idx`(`channel` ASC),
    INDEX `ChannelAccount_organizationId_idx`(`organizationId` ASC),
    PRIMARY KEY (`id` ASC)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `contact` (
    `id` VARCHAR(36) NOT NULL,
    `organizationId` VARCHAR(36) NOT NULL,
    `displayName` VARCHAR(191) NOT NULL,
    `firstName` VARCHAR(191) NULL,
    `lastName` VARCHAR(191) NULL,
    `phone` VARCHAR(191) NULL,
    `email` VARCHAR(191) NULL,
    `company` VARCHAR(191) NULL,
    `bio` TEXT NULL,
    `attributes` JSON NULL,
    `status` ENUM('ACTIVE', 'BLOCKED', 'ARCHIVED') NOT NULL DEFAULT 'ACTIVE',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `Contact_organizationId_email_idx`(`organizationId` ASC, `email` ASC),
    INDEX `Contact_organizationId_idx`(`organizationId` ASC),
    INDEX `Contact_organizationId_phone_idx`(`organizationId` ASC, `phone` ASC),
    PRIMARY KEY (`id` ASC)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `contactidentity` (
    `id` VARCHAR(36) NOT NULL,
    `organizationId` VARCHAR(36) NOT NULL,
    `contactId` VARCHAR(36) NOT NULL,
    `channel` ENUM('WHATSAPP', 'FACEBOOK', 'INSTAGRAM', 'SMS', 'EMAIL', 'WEBCHAT', 'PHONE') NOT NULL,
    `externalId` VARCHAR(191) NOT NULL,
    `username` VARCHAR(191) NULL,
    `phone` VARCHAR(191) NULL,
    `email` VARCHAR(191) NULL,
    `metadata` JSON NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `ContactIdentity_contactId_idx`(`contactId` ASC),
    UNIQUE INDEX `ContactIdentity_organizationId_channel_externalId_key`(`organizationId` ASC, `channel` ASC, `externalId` ASC),
    PRIMARY KEY (`id` ASC)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `contactlabel` (
    `id` VARCHAR(36) NOT NULL,
    `organizationId` VARCHAR(36) NOT NULL,
    `contactId` VARCHAR(36) NOT NULL,
    `labelId` VARCHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `ContactLabel_contactId_labelId_key`(`contactId` ASC, `labelId` ASC),
    INDEX `ContactLabel_labelId_idx`(`labelId` ASC),
    INDEX `ContactLabel_organizationId_idx`(`organizationId` ASC),
    PRIMARY KEY (`id` ASC)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `conversation` (
    `id` VARCHAR(36) NOT NULL,
    `organizationId` VARCHAR(36) NOT NULL,
    `contactId` VARCHAR(36) NOT NULL,
    `channelAccountId` VARCHAR(36) NULL,
    `assignedUserId` VARCHAR(36) NULL,
    `channel` ENUM('WHATSAPP', 'FACEBOOK', 'INSTAGRAM', 'SMS', 'EMAIL', 'WEBCHAT', 'PHONE') NOT NULL,
    `status` ENUM('OPEN', 'PENDING', 'RESOLVED', 'CLOSED') NOT NULL DEFAULT 'OPEN',
    `priority` ENUM('LOW', 'NORMAL', 'HIGH', 'URGENT') NOT NULL DEFAULT 'NORMAL',
    `subject` VARCHAR(191) NULL,
    `openedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `lastMessageAt` DATETIME(3) NULL,
    `resolvedAt` DATETIME(3) NULL,
    `closedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `inboxId` VARCHAR(36) NULL,

    INDEX `Conversation_assignedUserId_idx`(`assignedUserId` ASC),
    INDEX `Conversation_channelAccountId_fkey`(`channelAccountId` ASC),
    INDEX `Conversation_contactId_idx`(`contactId` ASC),
    INDEX `Conversation_inboxId_idx`(`inboxId` ASC),
    INDEX `Conversation_lastMessageAt_idx`(`lastMessageAt` ASC),
    INDEX `Conversation_organizationId_channel_idx`(`organizationId` ASC, `channel` ASC),
    INDEX `Conversation_organizationId_idx`(`organizationId` ASC),
    INDEX `Conversation_organizationId_status_idx`(`organizationId` ASC, `status` ASC),
    PRIMARY KEY (`id` ASC)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `conversationevent` (
    `id` VARCHAR(36) NOT NULL,
    `organizationId` VARCHAR(36) NOT NULL,
    `conversationId` VARCHAR(36) NOT NULL,
    `actorUserId` VARCHAR(36) NULL,
    `type` ENUM('CREATED', 'ASSIGNED', 'UNASSIGNED', 'RESOLVED', 'REOPENED', 'CLOSED', 'MESSAGE_RECEIVED', 'MESSAGE_SENT', 'NOTE_ADDED') NOT NULL,
    `metadata` JSON NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `ConversationEvent_actorUserId_fkey`(`actorUserId` ASC),
    INDEX `ConversationEvent_conversationId_createdAt_idx`(`conversationId` ASC, `createdAt` ASC),
    INDEX `ConversationEvent_organizationId_fkey`(`organizationId` ASC),
    PRIMARY KEY (`id` ASC)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `conversationlabel` (
    `id` VARCHAR(36) NOT NULL,
    `organizationId` VARCHAR(36) NOT NULL,
    `conversationId` VARCHAR(36) NOT NULL,
    `labelId` VARCHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `ConversationLabel_conversationId_labelId_key`(`conversationId` ASC, `labelId` ASC),
    INDEX `ConversationLabel_labelId_idx`(`labelId` ASC),
    INDEX `ConversationLabel_organizationId_idx`(`organizationId` ASC),
    PRIMARY KEY (`id` ASC)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `conversationread` (
    `id` VARCHAR(36) NOT NULL,
    `organizationId` VARCHAR(36) NOT NULL,
    `conversationId` VARCHAR(36) NOT NULL,
    `userId` VARCHAR(36) NOT NULL,
    `lastReadMessageId` VARCHAR(36) NULL,
    `readAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `ConversationRead_conversationId_userId_key`(`conversationId` ASC, `userId` ASC),
    INDEX `ConversationRead_organizationId_idx`(`organizationId` ASC),
    INDEX `ConversationRead_userId_idx`(`userId` ASC),
    PRIMARY KEY (`id` ASC)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `inbox` (
    `id` VARCHAR(36) NOT NULL,
    `organizationId` VARCHAR(36) NOT NULL,
    `teamId` VARCHAR(36) NULL,
    `channelAccountId` VARCHAR(36) NULL,
    `name` VARCHAR(191) NOT NULL,
    `status` ENUM('ACTIVE', 'DISABLED') NOT NULL DEFAULT 'ACTIVE',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `Inbox_channelAccountId_idx`(`channelAccountId` ASC),
    INDEX `Inbox_organizationId_idx`(`organizationId` ASC),
    INDEX `Inbox_teamId_idx`(`teamId` ASC),
    PRIMARY KEY (`id` ASC)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `label` (
    `id` VARCHAR(36) NOT NULL,
    `organizationId` VARCHAR(36) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `color` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `Label_organizationId_idx`(`organizationId` ASC),
    UNIQUE INDEX `Label_organizationId_name_key`(`organizationId` ASC, `name` ASC),
    PRIMARY KEY (`id` ASC)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `message` (
    `id` VARCHAR(36) NOT NULL,
    `organizationId` VARCHAR(36) NOT NULL,
    `conversationId` VARCHAR(36) NOT NULL,
    `contactId` VARCHAR(36) NOT NULL,
    `senderUserId` VARCHAR(36) NULL,
    `direction` ENUM('INBOUND', 'OUTBOUND', 'INTERNAL') NOT NULL,
    `type` ENUM('TEXT', 'IMAGE', 'AUDIO', 'VIDEO', 'DOCUMENT', 'LOCATION', 'CONTACT', 'STICKER', 'TEMPLATE', 'INTERACTIVE', 'SYSTEM', 'NOTE') NOT NULL,
    `body` TEXT NULL,
    `mediaUrl` TEXT NULL,
    `mimeType` VARCHAR(191) NULL,
    `externalMessageId` VARCHAR(191) NULL,
    `replyToMessageId` VARCHAR(191) NULL,
    `status` ENUM('QUEUED', 'SENT', 'DELIVERED', 'READ', 'FAILED', 'RECEIVED') NOT NULL DEFAULT 'QUEUED',
    `metadata` JSON NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `purpose` ENUM('NORMAL', 'FOLLOW_UP') NOT NULL DEFAULT 'NORMAL',

    INDEX `Message_contactId_idx`(`contactId` ASC),
    INDEX `Message_conversationId_createdAt_idx`(`conversationId` ASC, `createdAt` ASC),
    UNIQUE INDEX `Message_organizationId_externalMessageId_key`(`organizationId` ASC, `externalMessageId` ASC),
    INDEX `Message_senderUserId_fkey`(`senderUserId` ASC),
    PRIMARY KEY (`id` ASC)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `organization` (
    `id` VARCHAR(36) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `slug` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `Organization_slug_key`(`slug` ASC),
    PRIMARY KEY (`id` ASC)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `team` (
    `id` VARCHAR(36) NOT NULL,
    `organizationId` VARCHAR(36) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `description` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `Team_organizationId_idx`(`organizationId` ASC),
    UNIQUE INDEX `Team_organizationId_name_key`(`organizationId` ASC, `name` ASC),
    PRIMARY KEY (`id` ASC)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `teammember` (
    `id` VARCHAR(36) NOT NULL,
    `teamId` VARCHAR(36) NOT NULL,
    `userId` VARCHAR(36) NOT NULL,
    `role` ENUM('MEMBER', 'LEAD') NOT NULL DEFAULT 'MEMBER',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `TeamMember_teamId_userId_key`(`teamId` ASC, `userId` ASC),
    INDEX `TeamMember_userId_idx`(`userId` ASC),
    PRIMARY KEY (`id` ASC)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `user` (
    `id` VARCHAR(36) NOT NULL,
    `organizationId` VARCHAR(36) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `email` VARCHAR(191) NOT NULL,
    `passwordHash` VARCHAR(191) NOT NULL,
    `role` ENUM('SUPER_ADMIN', 'ADMIN', 'SUPERVISOR', 'AGENT') NOT NULL DEFAULT 'AGENT',
    `status` ENUM('ACTIVE', 'SUSPENDED') NOT NULL DEFAULT 'ACTIVE',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `User_organizationId_email_key`(`organizationId` ASC, `email` ASC),
    INDEX `User_organizationId_idx`(`organizationId` ASC),
    PRIMARY KEY (`id` ASC)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `webchatalloweddomain` (
    `id` VARCHAR(36) NOT NULL,
    `widgetId` VARCHAR(36) NOT NULL,
    `domain` VARCHAR(190) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `WebChatAllowedDomain_widgetId_domain_key`(`widgetId` ASC, `domain` ASC),
    INDEX `WebChatAllowedDomain_widgetId_idx`(`widgetId` ASC),
    PRIMARY KEY (`id` ASC)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `webchatsession` (
    `id` VARCHAR(36) NOT NULL,
    `organizationId` VARCHAR(36) NOT NULL,
    `widgetId` VARCHAR(36) NOT NULL,
    `visitorId` VARCHAR(64) NOT NULL,
    `contactId` VARCHAR(36) NULL,
    `conversationId` VARCHAR(36) NULL,
    `userAgent` TEXT NULL,
    `ipHash` VARCHAR(128) NULL,
    `lastSeenAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `expiresAt` DATETIME(3) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `WebChatSession_conversationId_idx`(`conversationId` ASC),
    INDEX `WebChatSession_organizationId_idx`(`organizationId` ASC),
    INDEX `WebChatSession_visitorId_idx`(`visitorId` ASC),
    INDEX `WebChatSession_widgetId_idx`(`widgetId` ASC),
    PRIMARY KEY (`id` ASC)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `webchatwidget` (
    `id` VARCHAR(36) NOT NULL,
    `organizationId` VARCHAR(36) NOT NULL,
    `channelAccountId` VARCHAR(36) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `publicKey` VARCHAR(100) NOT NULL,
    `title` VARCHAR(191) NOT NULL DEFAULT 'Chat with us',
    `welcomeMessage` TEXT NULL,
    `primaryColor` VARCHAR(191) NOT NULL DEFAULT '#2563eb',
    `position` VARCHAR(191) NOT NULL DEFAULT 'RIGHT',
    `status` ENUM('ACTIVE', 'DISABLED') NOT NULL DEFAULT 'ACTIVE',
    `metadata` JSON NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `WebChatWidget_channelAccountId_idx`(`channelAccountId` ASC),
    INDEX `WebChatWidget_organizationId_idx`(`organizationId` ASC),
    UNIQUE INDEX `WebChatWidget_publicKey_key`(`publicKey` ASC),
    PRIMARY KEY (`id` ASC)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `webhookreceipt` (
    `id` VARCHAR(36) NOT NULL,
    `source` VARCHAR(191) NOT NULL,
    `externalEventId` VARCHAR(191) NULL,
    `payload` JSON NOT NULL,
    `processedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `WebhookReceipt_externalEventId_idx`(`externalEventId` ASC),
    INDEX `WebhookReceipt_source_idx`(`source` ASC),
    PRIMARY KEY (`id` ASC)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

