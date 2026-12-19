-- Optional exam date of a course; the course list puts the nearest upcoming exam first.
ALTER TABLE `Course` ADD COLUMN `examDate` DATE NULL;
