-- AlterTable
ALTER TABLE `strategies` ADD COLUMN `collab_epoch` INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE `strategy_collab_states` (
    `strategy_id` VARCHAR(191) NOT NULL,
    `epoch` INTEGER NOT NULL,
    `state` LONGBLOB NOT NULL,
    `updated_at` DATETIME(3) NOT NULL,

    PRIMARY KEY (`strategy_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `strategy_comments` (
    `id` VARCHAR(191) NOT NULL,
    `strategy_id` VARCHAR(191) NOT NULL,
    `author_id` VARCHAR(191) NOT NULL,
    `parent_id` VARCHAR(191) NULL,
    `body` VARCHAR(1000) NOT NULL,
    `phase_id` VARCHAR(32) NULL,
    `element_id` VARCHAR(32) NULL,
    `resolved_at` DATETIME(3) NULL,
    `resolved_by_id` VARCHAR(191) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `strategy_comments_strategy_id_created_at_idx`(`strategy_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `strategy_collab_states` ADD CONSTRAINT `strategy_collab_states_strategy_id_fkey` FOREIGN KEY (`strategy_id`) REFERENCES `strategies`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `strategy_comments` ADD CONSTRAINT `strategy_comments_strategy_id_fkey` FOREIGN KEY (`strategy_id`) REFERENCES `strategies`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `strategy_comments` ADD CONSTRAINT `strategy_comments_author_id_fkey` FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `strategy_comments` ADD CONSTRAINT `strategy_comments_resolved_by_id_fkey` FOREIGN KEY (`resolved_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `strategy_comments` ADD CONSTRAINT `strategy_comments_parent_id_fkey` FOREIGN KEY (`parent_id`) REFERENCES `strategy_comments`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
