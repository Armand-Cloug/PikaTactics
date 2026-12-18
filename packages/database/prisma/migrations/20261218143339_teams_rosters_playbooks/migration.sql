-- CreateTable
CREATE TABLE `team_invitations` (
    `id` VARCHAR(191) NOT NULL,
    `team_id` VARCHAR(191) NOT NULL,
    `token_hash` CHAR(64) NOT NULL,
    `role` ENUM('OWNER', 'MANAGER', 'COACH', 'ANALYST', 'IGL', 'PLAYER', 'SUBSTITUTE') NOT NULL DEFAULT 'PLAYER',
    `steam_id64` VARCHAR(20) NULL,
    `max_uses` INTEGER NOT NULL,
    `uses` INTEGER NOT NULL DEFAULT 0,
    `expires_at` DATETIME(3) NOT NULL,
    `revoked_at` DATETIME(3) NULL,
    `created_by_id` VARCHAR(191) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `team_invitations_token_hash_key`(`token_hash`),
    INDEX `team_invitations_team_id_expires_at_idx`(`team_id`, `expires_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `rosters` (
    `id` VARCHAR(191) NOT NULL,
    `team_id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(40) NOT NULL,
    `description` VARCHAR(200) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `rosters_team_id_name_key`(`team_id`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `roster_members` (
    `roster_id` VARCHAR(191) NOT NULL,
    `member_id` VARCHAR(191) NOT NULL,
    `slot` ENUM('STARTER', 'SUBSTITUTE', 'STAFF') NOT NULL DEFAULT 'STARTER',
    `position` INTEGER NOT NULL DEFAULT 0,

    INDEX `roster_members_member_id_idx`(`member_id`),
    PRIMARY KEY (`roster_id`, `member_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `playbooks` (
    `id` VARCHAR(191) NOT NULL,
    `team_id` VARCHAR(191) NULL,
    `owner_id` VARCHAR(191) NULL,
    `name` VARCHAR(60) NOT NULL,
    `description` VARCHAR(500) NULL,
    `created_by_id` VARCHAR(191) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `playbooks_team_id_updated_at_idx`(`team_id`, `updated_at`),
    INDEX `playbooks_owner_id_updated_at_idx`(`owner_id`, `updated_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `playbook_items` (
    `playbook_id` VARCHAR(191) NOT NULL,
    `strategy_id` VARCHAR(191) NOT NULL,
    `position` INTEGER NOT NULL,
    `note` VARCHAR(200) NULL,
    `added_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `playbook_items_strategy_id_idx`(`strategy_id`),
    PRIMARY KEY (`playbook_id`, `strategy_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `team_invitations` ADD CONSTRAINT `team_invitations_team_id_fkey` FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `team_invitations` ADD CONSTRAINT `team_invitations_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `rosters` ADD CONSTRAINT `rosters_team_id_fkey` FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `roster_members` ADD CONSTRAINT `roster_members_roster_id_fkey` FOREIGN KEY (`roster_id`) REFERENCES `rosters`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `roster_members` ADD CONSTRAINT `roster_members_member_id_fkey` FOREIGN KEY (`member_id`) REFERENCES `team_members`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `playbooks` ADD CONSTRAINT `playbooks_team_id_fkey` FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `playbooks` ADD CONSTRAINT `playbooks_owner_id_fkey` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `playbooks` ADD CONSTRAINT `playbooks_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `playbook_items` ADD CONSTRAINT `playbook_items_playbook_id_fkey` FOREIGN KEY (`playbook_id`) REFERENCES `playbooks`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `playbook_items` ADD CONSTRAINT `playbook_items_strategy_id_fkey` FOREIGN KEY (`strategy_id`) REFERENCES `strategies`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
