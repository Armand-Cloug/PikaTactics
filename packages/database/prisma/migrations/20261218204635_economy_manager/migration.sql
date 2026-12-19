-- AlterTable
ALTER TABLE `map_extraction_jobs` ADD COLUMN `kind` ENUM('MAPS', 'ECONOMY') NOT NULL DEFAULT 'MAPS';

-- CreateTable
CREATE TABLE `economy_rule_sets` (
    `id` VARCHAR(191) NOT NULL,
    `version` INTEGER NOT NULL,
    `status` ENUM('DRAFT', 'ACTIVE', 'ARCHIVED') NOT NULL DEFAULT 'DRAFT',
    `game_build` VARCHAR(32) NULL,
    `manifest_id` VARCHAR(32) NULL,
    `extracted_at` DATETIME(3) NULL,
    `data` JSON NOT NULL,
    `data_hash` CHAR(64) NOT NULL,
    `sources` JSON NOT NULL,
    `changes` JSON NOT NULL,
    `extraction_id` VARCHAR(191) NULL,
    `activated_at` DATETIME(3) NULL,
    `activated_by_id` VARCHAR(191) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `economy_rule_sets_version_key`(`version`),
    INDEX `economy_rule_sets_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `economy_scenarios` (
    `id` VARCHAR(191) NOT NULL,
    `team_id` VARCHAR(191) NULL,
    `owner_id` VARCHAR(191) NULL,
    `author_id` VARCHAR(191) NULL,
    `updated_by_id` VARCHAR(191) NULL,
    `rule_set_id` VARCHAR(191) NOT NULL,
    `strategy_id` VARCHAR(191) NULL,
    `title` VARCHAR(80) NOT NULL,
    `description` VARCHAR(500) NULL,
    `document` JSON NOT NULL,
    `revision` INTEGER NOT NULL DEFAULT 1,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `economy_scenarios_team_id_updated_at_idx`(`team_id`, `updated_at`),
    INDEX `economy_scenarios_owner_id_updated_at_idx`(`owner_id`, `updated_at`),
    INDEX `economy_scenarios_strategy_id_idx`(`strategy_id`),
    INDEX `economy_scenarios_rule_set_id_idx`(`rule_set_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `map_extraction_jobs_kind_created_at_idx` ON `map_extraction_jobs`(`kind`, `created_at`);

-- AddForeignKey
ALTER TABLE `economy_rule_sets` ADD CONSTRAINT `economy_rule_sets_extraction_id_fkey` FOREIGN KEY (`extraction_id`) REFERENCES `map_extraction_jobs`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `economy_rule_sets` ADD CONSTRAINT `economy_rule_sets_activated_by_id_fkey` FOREIGN KEY (`activated_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `economy_scenarios` ADD CONSTRAINT `economy_scenarios_team_id_fkey` FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `economy_scenarios` ADD CONSTRAINT `economy_scenarios_owner_id_fkey` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `economy_scenarios` ADD CONSTRAINT `economy_scenarios_author_id_fkey` FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `economy_scenarios` ADD CONSTRAINT `economy_scenarios_updated_by_id_fkey` FOREIGN KEY (`updated_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `economy_scenarios` ADD CONSTRAINT `economy_scenarios_rule_set_id_fkey` FOREIGN KEY (`rule_set_id`) REFERENCES `economy_rule_sets`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `economy_scenarios` ADD CONSTRAINT `economy_scenarios_strategy_id_fkey` FOREIGN KEY (`strategy_id`) REFERENCES `strategies`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
