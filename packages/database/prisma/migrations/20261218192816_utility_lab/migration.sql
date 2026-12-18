-- AlterTable
ALTER TABLE `game_maps` ADD COLUMN `layout_changed_at` DATETIME(3) NULL,
    ADD COLUMN `layout_version` INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE `lineups` (
    `id` VARCHAR(191) NOT NULL,
    `team_id` VARCHAR(191) NULL,
    `owner_id` VARCHAR(191) NULL,
    `author_id` VARCHAR(191) NULL,
    `updated_by_id` VARCHAR(191) NULL,
    `title` VARCHAR(80) NOT NULL,
    `description` VARCHAR(500) NULL,
    `map_slug` VARCHAR(48) NOT NULL,
    `map_version` INTEGER NOT NULL DEFAULT 1,
    `side` ENUM('T', 'CT', 'BOTH') NOT NULL,
    `grenade` ENUM('SMOKE', 'FLASH', 'HE', 'MOLOTOV', 'INCENDIARY', 'DECOY') NOT NULL,
    `status` ENUM('DRAFT', 'PUBLISHED') NOT NULL DEFAULT 'DRAFT',
    `difficulty` ENUM('EASY', 'MEDIUM', 'HARD') NOT NULL DEFAULT 'MEDIUM',
    `movement` ENUM('STAND', 'CROUCH', 'JUMP', 'WALK', 'RUN', 'RUN_JUMP') NOT NULL DEFAULT 'STAND',
    `click` ENUM('LEFT', 'RIGHT', 'BOTH') NOT NULL DEFAULT 'LEFT',
    `throw_x` DOUBLE NOT NULL,
    `throw_y` DOUBLE NOT NULL,
    `throw_floor` ENUM('MAIN', 'LOWER') NOT NULL DEFAULT 'MAIN',
    `land_x` DOUBLE NOT NULL,
    `land_y` DOUBLE NOT NULL,
    `land_floor` ENUM('MAIN', 'LOWER') NOT NULL DEFAULT 'MAIN',
    `throw_spot` VARCHAR(120) NULL,
    `aim` VARCHAR(300) NULL,
    `instructions` VARCHAR(2000) NULL,
    `setpos` VARCHAR(160) NULL,
    `video_url` VARCHAR(500) NULL,
    `tags` JSON NOT NULL,
    `verification` ENUM('UNVERIFIED', 'VERIFIED', 'BROKEN') NOT NULL DEFAULT 'UNVERIFIED',
    `verified_at` DATETIME(3) NULL,
    `verified_by_id` VARCHAR(191) NULL,
    `verification_note` VARCHAR(200) NULL,
    `source_id` VARCHAR(191) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `lineups_team_id_map_slug_idx`(`team_id`, `map_slug`),
    INDEX `lineups_owner_id_map_slug_idx`(`owner_id`, `map_slug`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `lineup_media` (
    `id` VARCHAR(191) NOT NULL,
    `lineup_id` VARCHAR(191) NOT NULL,
    `key` VARCHAR(80) NOT NULL,
    `mime` VARCHAR(16) NOT NULL,
    `width` INTEGER NOT NULL,
    `height` INTEGER NOT NULL,
    `bytes` INTEGER NOT NULL,
    `kind` ENUM('POSITION', 'AIM', 'RESULT', 'OTHER') NOT NULL DEFAULT 'OTHER',
    `caption` VARCHAR(120) NULL,
    `position` INTEGER NOT NULL,
    `uploaded_by_id` VARCHAR(191) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `lineup_media_key_key`(`key`),
    INDEX `lineup_media_lineup_id_position_idx`(`lineup_id`, `position`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `lineup_favorites` (
    `user_id` VARCHAR(191) NOT NULL,
    `lineup_id` VARCHAR(191) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `lineup_favorites_lineup_id_idx`(`lineup_id`),
    PRIMARY KEY (`user_id`, `lineup_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `playbook_lineups` (
    `playbook_id` VARCHAR(191) NOT NULL,
    `lineup_id` VARCHAR(191) NOT NULL,
    `position` INTEGER NOT NULL,
    `note` VARCHAR(200) NULL,
    `added_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `playbook_lineups_lineup_id_idx`(`lineup_id`),
    PRIMARY KEY (`playbook_id`, `lineup_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `strategy_lineups` (
    `strategy_id` VARCHAR(191) NOT NULL,
    `lineup_id` VARCHAR(191) NOT NULL,

    INDEX `strategy_lineups_lineup_id_idx`(`lineup_id`),
    PRIMARY KEY (`strategy_id`, `lineup_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `lineups` ADD CONSTRAINT `lineups_team_id_fkey` FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `lineups` ADD CONSTRAINT `lineups_owner_id_fkey` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `lineups` ADD CONSTRAINT `lineups_author_id_fkey` FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `lineups` ADD CONSTRAINT `lineups_updated_by_id_fkey` FOREIGN KEY (`updated_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `lineups` ADD CONSTRAINT `lineups_verified_by_id_fkey` FOREIGN KEY (`verified_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `lineups` ADD CONSTRAINT `lineups_source_id_fkey` FOREIGN KEY (`source_id`) REFERENCES `lineups`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `lineup_media` ADD CONSTRAINT `lineup_media_lineup_id_fkey` FOREIGN KEY (`lineup_id`) REFERENCES `lineups`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `lineup_media` ADD CONSTRAINT `lineup_media_uploaded_by_id_fkey` FOREIGN KEY (`uploaded_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `lineup_favorites` ADD CONSTRAINT `lineup_favorites_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `lineup_favorites` ADD CONSTRAINT `lineup_favorites_lineup_id_fkey` FOREIGN KEY (`lineup_id`) REFERENCES `lineups`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `playbook_lineups` ADD CONSTRAINT `playbook_lineups_playbook_id_fkey` FOREIGN KEY (`playbook_id`) REFERENCES `playbooks`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `playbook_lineups` ADD CONSTRAINT `playbook_lineups_lineup_id_fkey` FOREIGN KEY (`lineup_id`) REFERENCES `lineups`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `strategy_lineups` ADD CONSTRAINT `strategy_lineups_strategy_id_fkey` FOREIGN KEY (`strategy_id`) REFERENCES `strategies`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `strategy_lineups` ADD CONSTRAINT `strategy_lineups_lineup_id_fkey` FOREIGN KEY (`lineup_id`) REFERENCES `lineups`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
