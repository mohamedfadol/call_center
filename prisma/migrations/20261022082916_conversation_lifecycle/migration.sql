
-- Bevatel conversation lifecycle migration
-- Existing foreign keys are created by the earlier
-- add_notifications migration.
-- Intended for a fresh migration replay.

-- AlterTable: conversation
ALTER TABLE `conversation`
    ADD COLUMN `snoozedUntil` DATETIME(3) NULL,
    ADD COLUMN `statusChangedAt` DATETIME(3)
        NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    ADD COLUMN `statusChangedById` VARCHAR(191) NULL,
    MODIFY `status` ENUM(
        'OPEN',
        'PENDING',
        'RESOLVED',
        'CLOSED',
        'SNOOZED'
    ) NOT NULL DEFAULT 'OPEN';

-- AlterTable: conversationevent
ALTER TABLE `conversationevent`
    ADD COLUMN `fromStatus` ENUM(
        'OPEN',
        'PENDING',
        'RESOLVED',
        'CLOSED',
        'SNOOZED'
    ) NULL,
    ADD COLUMN `reason` VARCHAR(191) NULL,
    ADD COLUMN `toStatus` ENUM(
        'OPEN',
        'PENDING',
        'RESOLVED',
        'CLOSED',
        'SNOOZED'
    ) NULL,
    MODIFY `type` ENUM(
        'CREATED',
        'ASSIGNED',
        'UNASSIGNED',
        'RESOLVED',
        'REOPENED',
        'CLOSED',
        'STATUS_CHANGED',
        'AUTO_REOPENED',
        'SNOOZE_EXPIRED',
        'MESSAGE_RECEIVED',
        'MESSAGE_SENT',
        'NOTE_ADDED'
    ) NOT NULL;

-- AlterTable: Notification
ALTER TABLE `Notification`
    MODIFY `type` ENUM(
        'NEW_MESSAGE',
        'CONVERSATION_ASSIGNED',
        'CONVERSATION_UNASSIGNED',
        'CONVERSATION_RESOLVED',
        'CONVERSATION_REOPENED',
        'MENTION',
        'SYSTEM'
    ) NOT NULL;

-- CreateIndex
CREATE INDEX
    `ConversationEvent_organizationId_conversationId_createdAt_idx`
ON `conversationevent` (
    `organizationId`,
    `conversationId`,
    `createdAt`
);
     