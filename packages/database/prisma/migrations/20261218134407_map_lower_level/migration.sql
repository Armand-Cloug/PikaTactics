-- AlterTable
ALTER TABLE `game_maps` ADD COLUMN `lower_bytes` INTEGER NULL,
    ADD COLUMN `lower_height` INTEGER NULL,
    ADD COLUMN `lower_key` VARCHAR(80) NULL,
    ADD COLUMN `lower_mime` VARCHAR(16) NULL,
    ADD COLUMN `lower_source_path` VARCHAR(255) NULL,
    ADD COLUMN `lower_width` INTEGER NULL;
