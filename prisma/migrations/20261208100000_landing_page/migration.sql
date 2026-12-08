CREATE TABLE `landingpagesetting` (
 `id` VARCHAR(36) NOT NULL,
 `draft` JSON NOT NULL,
 `published` JSON NULL,
 `updatedAt` DATETIME(3) NOT NULL,
 `publishedAt` DATETIME(3) NULL,
 PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
