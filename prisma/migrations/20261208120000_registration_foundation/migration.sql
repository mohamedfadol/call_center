CREATE TABLE `organizationregistration` (
 `id` VARCHAR(36) NOT NULL, `organizationName` VARCHAR(150) NOT NULL,
 `slug` VARCHAR(100) NOT NULL, `adminName` VARCHAR(150) NOT NULL,
 `email` VARCHAR(191) NOT NULL, `priceId` VARCHAR(36) NOT NULL,
 `status` ENUM('PENDING_EMAIL_VERIFICATION','PENDING_APPROVAL','APPROVED','REJECTED','ARCHIVED') NOT NULL DEFAULT 'PENDING_EMAIL_VERIFICATION',
 `emailVerifiedAt` DATETIME(3) NULL, `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), `updatedAt` DATETIME(3) NOT NULL,
 PRIMARY KEY (`id`), INDEX `organizationregistration_status_createdAt_idx` (`status`,`createdAt`), INDEX `organizationregistration_slug_idx` (`slug`), INDEX `organizationregistration_email_idx` (`email`),
 CONSTRAINT `organizationregistration_priceId_fkey` FOREIGN KEY (`priceId`) REFERENCES `subscriptionplanprice` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
