-- CreateTable
CREATE TABLE `map_extraction_jobs` (
    `id` VARCHAR(191) NOT NULL,
    `status` ENUM('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED') NOT NULL DEFAULT 'QUEUED',
    `requested_by_id` VARCHAR(191) NULL,
    `activate_new` BOOLEAN NOT NULL DEFAULT false,
    `cancel_requested` BOOLEAN NOT NULL DEFAULT false,
    `step` VARCHAR(16) NULL,
    `done` INTEGER NOT NULL DEFAULT 0,
    `total` INTEGER NOT NULL DEFAULT 0,
    `game_build` VARCHAR(32) NULL,
    `manifest_id` VARCHAR(32) NULL,
    `downloaded_bytes` INTEGER NOT NULL DEFAULT 0,
    `results` JSON NOT NULL,
    `skipped` JSON NOT NULL,
    `error` VARCHAR(500) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `started_at` DATETIME(3) NULL,
    `heartbeat_at` DATETIME(3) NULL,
    `finished_at` DATETIME(3) NULL,

    INDEX `map_extraction_jobs_status_created_at_idx`(`status`, `created_at`),
    INDEX `map_extraction_jobs_created_at_idx`(`created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `map_extraction_jobs` ADD CONSTRAINT `map_extraction_jobs_requested_by_id_fkey` FOREIGN KEY (`requested_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
