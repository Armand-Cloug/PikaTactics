-- CreateTable
CREATE TABLE `community_publications` (
    `id` VARCHAR(191) NOT NULL,
    `kind` ENUM('STRATEGY', 'PLAYBOOK', 'LINEUP', 'EXERCISE', 'QUIZ') NOT NULL,
    `visibility` ENUM('LINK', 'PUBLIC') NOT NULL,
    `status` ENUM('ACTIVE', 'HIDDEN') NOT NULL DEFAULT 'ACTIVE',
    `share_token_hash` CHAR(64) NULL,
    `title` VARCHAR(80) NOT NULL,
    `summary` VARCHAR(500) NULL,
    `language` ENUM('fr', 'en') NOT NULL,
    `tags` JSON NOT NULL,
    `map_slug` VARCHAR(48) NULL,
    `side` ENUM('T', 'CT', 'BOTH') NULL,
    `grenade` ENUM('SMOKE', 'FLASH', 'HE', 'MOLOTOV', 'INCENDIARY', 'DECOY') NULL,
    `allow_comments` BOOLEAN NOT NULL DEFAULT true,
    `snapshot` JSON NOT NULL,
    `snapshot_bytes` INTEGER NOT NULL,
    `content_version` INTEGER NOT NULL DEFAULT 1,
    `strategy_id` VARCHAR(191) NULL,
    `playbook_id` VARCHAR(191) NULL,
    `lineup_id` VARCHAR(191) NULL,
    `exercise_id` VARCHAR(191) NULL,
    `quiz_id` VARCHAR(191) NULL,
    `team_id` VARCHAR(191) NULL,
    `author_id` VARCHAR(191) NULL,
    `rating_count` INTEGER NOT NULL DEFAULT 0,
    `rating_sum` INTEGER NOT NULL DEFAULT 0,
    `rating_average` DOUBLE NULL,
    `favorite_count` INTEGER NOT NULL DEFAULT 0,
    `copy_count` INTEGER NOT NULL DEFAULT 0,
    `comment_count` INTEGER NOT NULL DEFAULT 0,
    `open_report_count` INTEGER NOT NULL DEFAULT 0,
    `hidden_at` DATETIME(3) NULL,
    `hidden_reason` VARCHAR(300) NULL,
    `hidden_by_id` VARCHAR(191) NULL,
    `published_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `content_updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `community_publications_share_token_hash_key`(`share_token_hash`),
    UNIQUE INDEX `community_publications_strategy_id_key`(`strategy_id`),
    UNIQUE INDEX `community_publications_playbook_id_key`(`playbook_id`),
    UNIQUE INDEX `community_publications_lineup_id_key`(`lineup_id`),
    UNIQUE INDEX `community_publications_exercise_id_key`(`exercise_id`),
    UNIQUE INDEX `community_publications_quiz_id_key`(`quiz_id`),
    INDEX `community_publications_status_visibility_published_at_idx`(`status`, `visibility`, `published_at`),
    INDEX `community_publications_status_visibility_kind_published_at_idx`(`status`, `visibility`, `kind`, `published_at`),
    INDEX `community_publications_status_visibility_rating_average_idx`(`status`, `visibility`, `rating_average`),
    INDEX `community_publications_status_visibility_copy_count_idx`(`status`, `visibility`, `copy_count`),
    INDEX `community_publications_status_visibility_favorite_count_idx`(`status`, `visibility`, `favorite_count`),
    INDEX `community_publications_map_slug_idx`(`map_slug`),
    INDEX `community_publications_author_id_published_at_idx`(`author_id`, `published_at`),
    INDEX `community_publications_team_id_idx`(`team_id`),
    INDEX `community_publications_hidden_by_id_idx`(`hidden_by_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `community_media` (
    `id` VARCHAR(191) NOT NULL,
    `publication_id` VARCHAR(191) NOT NULL,
    `key` VARCHAR(80) NOT NULL,
    `mime` VARCHAR(16) NOT NULL,
    `width` INTEGER NOT NULL,
    `height` INTEGER NOT NULL,
    `bytes` INTEGER NOT NULL,
    `kind` ENUM('POSITION', 'AIM', 'RESULT', 'OTHER') NOT NULL DEFAULT 'OTHER',
    `caption` VARCHAR(120) NULL,
    `position` INTEGER NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `community_media_key_key`(`key`),
    INDEX `community_media_publication_id_position_idx`(`publication_id`, `position`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `community_ratings` (
    `publication_id` VARCHAR(191) NOT NULL,
    `user_id` VARCHAR(191) NOT NULL,
    `value` INTEGER NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `community_ratings_user_id_idx`(`user_id`),
    PRIMARY KEY (`publication_id`, `user_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `community_favorites` (
    `publication_id` VARCHAR(191) NOT NULL,
    `user_id` VARCHAR(191) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `community_favorites_user_id_created_at_idx`(`user_id`, `created_at`),
    PRIMARY KEY (`publication_id`, `user_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `community_comments` (
    `id` VARCHAR(191) NOT NULL,
    `publication_id` VARCHAR(191) NOT NULL,
    `author_id` VARCHAR(191) NOT NULL,
    `parent_id` VARCHAR(191) NULL,
    `body` VARCHAR(1000) NOT NULL,
    `status` ENUM('VISIBLE', 'HIDDEN') NOT NULL DEFAULT 'VISIBLE',
    `hidden_reason` VARCHAR(300) NULL,
    `hidden_by_id` VARCHAR(191) NULL,
    `hidden_at` DATETIME(3) NULL,
    `edited_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `community_comments_publication_id_created_at_idx`(`publication_id`, `created_at`),
    INDEX `community_comments_author_id_created_at_idx`(`author_id`, `created_at`),
    INDEX `community_comments_parent_id_idx`(`parent_id`),
    INDEX `community_comments_hidden_by_id_idx`(`hidden_by_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `community_copies` (
    `id` VARCHAR(191) NOT NULL,
    `publication_id` VARCHAR(191) NULL,
    `user_id` VARCHAR(191) NOT NULL,
    `kind` ENUM('STRATEGY', 'PLAYBOOK', 'LINEUP', 'EXERCISE', 'QUIZ') NOT NULL,
    `target_id` VARCHAR(32) NOT NULL,
    `team_id` VARCHAR(191) NULL,
    `source_title` VARCHAR(80) NOT NULL,
    `source_version` INTEGER NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `community_copies_kind_target_id_idx`(`kind`, `target_id`),
    INDEX `community_copies_publication_id_user_id_idx`(`publication_id`, `user_id`),
    INDEX `community_copies_user_id_idx`(`user_id`),
    INDEX `community_copies_team_id_idx`(`team_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `community_reports` (
    `id` VARCHAR(191) NOT NULL,
    `target_type` ENUM('PUBLICATION', 'COMMENT', 'USER') NOT NULL,
    `publication_id` VARCHAR(191) NULL,
    `comment_id` VARCHAR(191) NULL,
    `target_user_id` VARCHAR(191) NULL,
    `reporter_id` VARCHAR(191) NULL,
    `reason` ENUM('SPAM', 'ABUSE', 'ILLEGAL', 'PRIVATE_DATA', 'CHEATING', 'COPYRIGHT', 'OTHER') NOT NULL,
    `details` VARCHAR(1000) NULL,
    `status` ENUM('OPEN', 'RESOLVED', 'DISMISSED') NOT NULL DEFAULT 'OPEN',
    `resolution_note` VARCHAR(500) NULL,
    `resolved_by_id` VARCHAR(191) NULL,
    `resolved_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `community_reports_status_created_at_idx`(`status`, `created_at`),
    INDEX `community_reports_publication_id_idx`(`publication_id`),
    INDEX `community_reports_comment_id_idx`(`comment_id`),
    INDEX `community_reports_target_user_id_idx`(`target_user_id`),
    INDEX `community_reports_reporter_id_created_at_idx`(`reporter_id`, `created_at`),
    INDEX `community_reports_resolved_by_id_idx`(`resolved_by_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `quizzes` (
    `id` VARCHAR(191) NOT NULL,
    `team_id` VARCHAR(191) NULL,
    `owner_id` VARCHAR(191) NULL,
    `author_id` VARCHAR(191) NULL,
    `updated_by_id` VARCHAR(191) NULL,
    `title` VARCHAR(80) NOT NULL,
    `description` VARCHAR(1000) NULL,
    `theme` ENUM('CALLOUTS', 'MAPS', 'EQUIPMENT', 'GRENADES', 'ECONOMY', 'RULES', 'COMMUNICATION', 'STRATEGY', 'OTHER') NOT NULL,
    `difficulty` ENUM('EASY', 'MEDIUM', 'HARD') NOT NULL DEFAULT 'MEDIUM',
    `status` ENUM('DRAFT', 'PUBLISHED') NOT NULL DEFAULT 'DRAFT',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `quizzes_team_id_updated_at_idx`(`team_id`, `updated_at`),
    INDEX `quizzes_owner_id_updated_at_idx`(`owner_id`, `updated_at`),
    INDEX `quizzes_author_id_idx`(`author_id`),
    INDEX `quizzes_updated_by_id_idx`(`updated_by_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `quiz_questions` (
    `id` VARCHAR(191) NOT NULL,
    `quiz_id` VARCHAR(191) NOT NULL,
    `position` INTEGER NOT NULL,
    `type` ENUM('SINGLE', 'MULTIPLE', 'MAP_POINT', 'CALLOUT', 'MATCHING', 'NUMERIC', 'FREE_TEXT', 'BUY') NOT NULL,
    `prompt` VARCHAR(500) NOT NULL,
    `explanation` VARCHAR(1000) NULL,
    `data` JSON NOT NULL,
    `strategy_id` VARCHAR(191) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `quiz_questions_quiz_id_position_idx`(`quiz_id`, `position`),
    INDEX `quiz_questions_strategy_id_idx`(`strategy_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `quiz_attempts` (
    `id` VARCHAR(191) NOT NULL,
    `user_id` VARCHAR(191) NOT NULL,
    `mode` ENUM('QUIZ', 'GENERATED', 'REVIEW') NOT NULL,
    `quiz_id` VARCHAR(191) NULL,
    `team_id` VARCHAR(191) NULL,
    `generator` JSON NULL,
    `theme` ENUM('CALLOUTS', 'MAPS', 'EQUIPMENT', 'GRENADES', 'ECONOMY', 'RULES', 'COMMUNICATION', 'STRATEGY', 'OTHER') NOT NULL,
    `difficulty` ENUM('EASY', 'MEDIUM', 'HARD') NOT NULL,
    `title` VARCHAR(80) NOT NULL,
    `question_count` INTEGER NOT NULL,
    `answered_count` INTEGER NOT NULL DEFAULT 0,
    `correct_count` INTEGER NOT NULL DEFAULT 0,
    `score` DOUBLE NOT NULL DEFAULT 0,
    `started_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `completed_at` DATETIME(3) NULL,

    INDEX `quiz_attempts_user_id_started_at_idx`(`user_id`, `started_at`),
    INDEX `quiz_attempts_user_id_theme_completed_at_idx`(`user_id`, `theme`, `completed_at`),
    INDEX `quiz_attempts_quiz_id_user_id_idx`(`quiz_id`, `user_id`),
    INDEX `quiz_attempts_team_id_idx`(`team_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `quiz_answers` (
    `id` VARCHAR(191) NOT NULL,
    `attempt_id` VARCHAR(191) NOT NULL,
    `user_id` VARCHAR(191) NOT NULL,
    `position` INTEGER NOT NULL,
    `type` ENUM('SINGLE', 'MULTIPLE', 'MAP_POINT', 'CALLOUT', 'MATCHING', 'NUMERIC', 'FREE_TEXT', 'BUY') NOT NULL,
    `prompt` VARCHAR(500) NOT NULL,
    `explanation` VARCHAR(1000) NULL,
    `content` JSON NOT NULL,
    `view` JSON NOT NULL,
    `strategy_id` VARCHAR(32) NULL,
    `answer` JSON NULL,
    `correct` BOOLEAN NULL,
    `score` DOUBLE NULL,
    `answered_at` DATETIME(3) NULL,
    `reviewed_at` DATETIME(3) NULL,
    `source_answer_id` VARCHAR(32) NULL,

    INDEX `quiz_answers_user_id_correct_reviewed_at_answered_at_idx`(`user_id`, `correct`, `reviewed_at`, `answered_at`),
    UNIQUE INDEX `quiz_answers_attempt_id_position_key`(`attempt_id`, `position`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `community_publications` ADD CONSTRAINT `community_publications_strategy_id_fkey` FOREIGN KEY (`strategy_id`) REFERENCES `strategies`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `community_publications` ADD CONSTRAINT `community_publications_playbook_id_fkey` FOREIGN KEY (`playbook_id`) REFERENCES `playbooks`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `community_publications` ADD CONSTRAINT `community_publications_lineup_id_fkey` FOREIGN KEY (`lineup_id`) REFERENCES `lineups`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `community_publications` ADD CONSTRAINT `community_publications_exercise_id_fkey` FOREIGN KEY (`exercise_id`) REFERENCES `training_exercises`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `community_publications` ADD CONSTRAINT `community_publications_quiz_id_fkey` FOREIGN KEY (`quiz_id`) REFERENCES `quizzes`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `community_publications` ADD CONSTRAINT `community_publications_team_id_fkey` FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `community_publications` ADD CONSTRAINT `community_publications_author_id_fkey` FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `community_publications` ADD CONSTRAINT `community_publications_hidden_by_id_fkey` FOREIGN KEY (`hidden_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `community_media` ADD CONSTRAINT `community_media_publication_id_fkey` FOREIGN KEY (`publication_id`) REFERENCES `community_publications`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `community_ratings` ADD CONSTRAINT `community_ratings_publication_id_fkey` FOREIGN KEY (`publication_id`) REFERENCES `community_publications`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `community_ratings` ADD CONSTRAINT `community_ratings_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `community_favorites` ADD CONSTRAINT `community_favorites_publication_id_fkey` FOREIGN KEY (`publication_id`) REFERENCES `community_publications`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `community_favorites` ADD CONSTRAINT `community_favorites_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `community_comments` ADD CONSTRAINT `community_comments_publication_id_fkey` FOREIGN KEY (`publication_id`) REFERENCES `community_publications`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `community_comments` ADD CONSTRAINT `community_comments_author_id_fkey` FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `community_comments` ADD CONSTRAINT `community_comments_hidden_by_id_fkey` FOREIGN KEY (`hidden_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `community_comments` ADD CONSTRAINT `community_comments_parent_id_fkey` FOREIGN KEY (`parent_id`) REFERENCES `community_comments`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `community_copies` ADD CONSTRAINT `community_copies_publication_id_fkey` FOREIGN KEY (`publication_id`) REFERENCES `community_publications`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `community_copies` ADD CONSTRAINT `community_copies_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `community_copies` ADD CONSTRAINT `community_copies_team_id_fkey` FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `community_reports` ADD CONSTRAINT `community_reports_publication_id_fkey` FOREIGN KEY (`publication_id`) REFERENCES `community_publications`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `community_reports` ADD CONSTRAINT `community_reports_comment_id_fkey` FOREIGN KEY (`comment_id`) REFERENCES `community_comments`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `community_reports` ADD CONSTRAINT `community_reports_target_user_id_fkey` FOREIGN KEY (`target_user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `community_reports` ADD CONSTRAINT `community_reports_reporter_id_fkey` FOREIGN KEY (`reporter_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `community_reports` ADD CONSTRAINT `community_reports_resolved_by_id_fkey` FOREIGN KEY (`resolved_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `quizzes` ADD CONSTRAINT `quizzes_team_id_fkey` FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `quizzes` ADD CONSTRAINT `quizzes_owner_id_fkey` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `quizzes` ADD CONSTRAINT `quizzes_author_id_fkey` FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `quizzes` ADD CONSTRAINT `quizzes_updated_by_id_fkey` FOREIGN KEY (`updated_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `quiz_questions` ADD CONSTRAINT `quiz_questions_quiz_id_fkey` FOREIGN KEY (`quiz_id`) REFERENCES `quizzes`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `quiz_questions` ADD CONSTRAINT `quiz_questions_strategy_id_fkey` FOREIGN KEY (`strategy_id`) REFERENCES `strategies`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `quiz_attempts` ADD CONSTRAINT `quiz_attempts_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `quiz_attempts` ADD CONSTRAINT `quiz_attempts_quiz_id_fkey` FOREIGN KEY (`quiz_id`) REFERENCES `quizzes`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `quiz_attempts` ADD CONSTRAINT `quiz_attempts_team_id_fkey` FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `quiz_answers` ADD CONSTRAINT `quiz_answers_attempt_id_fkey` FOREIGN KEY (`attempt_id`) REFERENCES `quiz_attempts`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `quiz_answers` ADD CONSTRAINT `quiz_answers_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
