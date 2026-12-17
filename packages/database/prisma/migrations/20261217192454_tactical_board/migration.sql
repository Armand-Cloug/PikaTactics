-- CreateTable
CREATE TABLE `game_maps` (
    `id` VARCHAR(191) NOT NULL,
    `slug` VARCHAR(48) NOT NULL,
    `name` VARCHAR(48) NOT NULL,
    `active` BOOLEAN NOT NULL DEFAULT false,
    `background_key` VARCHAR(80) NULL,
    `background_mime` VARCHAR(16) NULL,
    `background_width` INTEGER NULL,
    `background_height` INTEGER NULL,
    `background_bytes` INTEGER NULL,
    `source_path` VARCHAR(255) NULL,
    `game_build` VARCHAR(32) NULL,
    `extracted_at` DATE NULL,
    `overview_pos_x` DOUBLE NULL,
    `overview_pos_y` DOUBLE NULL,
    `overview_scale` DOUBLE NULL,
    `callouts` JSON NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `game_maps_slug_key`(`slug`),
    INDEX `game_maps_active_idx`(`active`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `strategies` (
    `id` VARCHAR(191) NOT NULL,
    `team_id` VARCHAR(191) NULL,
    `owner_id` VARCHAR(191) NULL,
    `author_id` VARCHAR(191) NULL,
    `updated_by_id` VARCHAR(191) NULL,
    `map_slug` VARCHAR(48) NOT NULL,
    `side` ENUM('T', 'CT') NOT NULL,
    `status` ENUM('DRAFT', 'PUBLISHED') NOT NULL DEFAULT 'DRAFT',
    `title` VARCHAR(80) NOT NULL,
    `description` VARCHAR(1000) NULL,
    `tags` JSON NOT NULL,
    `document` JSON NOT NULL,
    `revision` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `strategies_team_id_updated_at_idx`(`team_id`, `updated_at`),
    INDEX `strategies_owner_id_updated_at_idx`(`owner_id`, `updated_at`),
    INDEX `strategies_map_slug_idx`(`map_slug`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `strategies` ADD CONSTRAINT `strategies_team_id_fkey` FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `strategies` ADD CONSTRAINT `strategies_owner_id_fkey` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `strategies` ADD CONSTRAINT `strategies_author_id_fkey` FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `strategies` ADD CONSTRAINT `strategies_updated_by_id_fkey` FOREIGN KEY (`updated_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
