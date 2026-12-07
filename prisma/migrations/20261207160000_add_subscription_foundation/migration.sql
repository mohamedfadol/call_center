CREATE TABLE `organizationsubscription` (
  `id` VARCHAR(36) NOT NULL,
  `organizationId` VARCHAR(36) NOT NULL,
  `planId` VARCHAR(36) NOT NULL,
  `priceId` VARCHAR(36) NOT NULL,
  `seedKey` VARCHAR(100) NULL,
  `planCode` VARCHAR(100) NOT NULL,
  `planName` VARCHAR(150) NOT NULL,
  `billingInterval` ENUM('MONTHLY','ANNUAL') NOT NULL,
  `amount` DECIMAL(12,2) NOT NULL,
  `currency` CHAR(3) NOT NULL,
  `status` ENUM('PENDING','TRIALING','ACTIVE','PAST_DUE','SUSPENDED','EXPIRED','CANCELED') NOT NULL DEFAULT 'PENDING',
  `periodStart` DATETIME(3) NULL,
  `periodEnd` DATETIME(3) NULL,
  `trialEndsAt` DATETIME(3) NULL,
  `cancelAtPeriodEnd` BOOLEAN NOT NULL DEFAULT false,
  `canceledAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  CONSTRAINT `organizationsubscription_organizationId_fkey` FOREIGN KEY (`organizationId`) REFERENCES `organization` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `organizationsubscription_planId_fkey` FOREIGN KEY (`planId`) REFERENCES `subscriptionplan` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `organizationsubscription_priceId_fkey` FOREIGN KEY (`priceId`) REFERENCES `subscriptionplanprice` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  UNIQUE INDEX `organizationsubscription_seedKey_key` (`seedKey`),
  INDEX `organizationsubscription_organizationId_status_idx` (`organizationId`,`status`),
  INDEX `organizationsubscription_planId_idx` (`planId`),
  INDEX `organizationsubscription_priceId_idx` (`priceId`),
  INDEX `organizationsubscription_status_periodEnd_idx` (`status`,`periodEnd`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `subscriptionentitlement` (
  `id` VARCHAR(36) NOT NULL,
  `subscriptionId` VARCHAR(36) NOT NULL,
  `featureCode` VARCHAR(100) NOT NULL,
  `featureName` VARCHAR(150) NOT NULL,
  `valueType` ENUM('BOOLEAN','LIMIT') NOT NULL,
  `enabled` BOOLEAN NOT NULL,
  `limitValue` INTEGER NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  CONSTRAINT `subscriptionentitlement_subscriptionId_fkey` FOREIGN KEY (`subscriptionId`) REFERENCES `organizationsubscription` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  UNIQUE INDEX `subscriptionentitlement_subscriptionId_featureCode_key` (`subscriptionId`,`featureCode`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `subscriptionevent` (
  `id` VARCHAR(36) NOT NULL,
  `subscriptionId` VARCHAR(36) NOT NULL,
  `action` VARCHAR(100) NOT NULL,
  `fromStatus` ENUM('PENDING','TRIALING','ACTIVE','PAST_DUE','SUSPENDED','EXPIRED','CANCELED') NULL,
  `toStatus` ENUM('PENDING','TRIALING','ACTIVE','PAST_DUE','SUSPENDED','EXPIRED','CANCELED') NULL,
  `actorPlatformUserId` VARCHAR(36) NULL,
  `metadata` JSON NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  CONSTRAINT `subscriptionevent_subscriptionId_fkey` FOREIGN KEY (`subscriptionId`) REFERENCES `organizationsubscription` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  INDEX `subscriptionevent_subscriptionId_createdAt_idx` (`subscriptionId`,`createdAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `subscriptioninvoice` (
  `id` VARCHAR(36) NOT NULL,
  `subscriptionId` VARCHAR(36) NOT NULL,
  `number` VARCHAR(100) NOT NULL,
  `status` ENUM('DRAFT','OPEN','PAID','VOID') NOT NULL DEFAULT 'DRAFT',
  `currency` CHAR(3) NOT NULL,
  `subtotal` DECIMAL(12,2) NOT NULL,
  `taxAmount` DECIMAL(12,2) NOT NULL,
  `total` DECIMAL(12,2) NOT NULL,
  `periodStart` DATETIME(3) NOT NULL,
  `periodEnd` DATETIME(3) NOT NULL,
  `dueAt` DATETIME(3) NULL,
  `paidAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  CONSTRAINT `subscriptioninvoice_subscriptionId_fkey` FOREIGN KEY (`subscriptionId`) REFERENCES `organizationsubscription` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  UNIQUE INDEX `subscriptioninvoice_number_key` (`number`),
  INDEX `subscriptioninvoice_subscriptionId_status_idx` (`subscriptionId`,`status`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `subscriptionpayment` (
  `id` VARCHAR(36) NOT NULL,
  `invoiceId` VARCHAR(36) NOT NULL,
  `status` ENUM('PENDING','SUCCEEDED','FAILED','REFUNDED') NOT NULL DEFAULT 'PENDING',
  `amount` DECIMAL(12,2) NOT NULL,
  `currency` CHAR(3) NOT NULL,
  `provider` VARCHAR(50) NOT NULL,
  `externalReference` VARCHAR(191) NOT NULL,
  `paidAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  CONSTRAINT `subscriptionpayment_invoiceId_fkey` FOREIGN KEY (`invoiceId`) REFERENCES `subscriptioninvoice` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  UNIQUE INDEX `subscriptionpayment_provider_externalReference_key` (`provider`,`externalReference`),
  INDEX `subscriptionpayment_invoiceId_status_idx` (`invoiceId`,`status`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
