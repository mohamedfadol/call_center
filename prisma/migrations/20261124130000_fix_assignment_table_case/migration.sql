-- The teams/assignment migration created these tables with PascalCase names,
-- but the Prisma models map to lowercase names. On servers where MySQL table
-- names are case-sensitive (lower_case_table_names=0, the Linux default) the
-- app could not find them. Rename each one only if the PascalCase table exists,
-- so this is a no-op where the lowercase table is already in place.

SET @rename_sql = IF(
  EXISTS(SELECT 1 FROM information_schema.tables WHERE table_schema = DATABASE() AND BINARY table_name = 'SupportTeam'),
  'RENAME TABLE `SupportTeam` TO `supportteam`', 'DO 0');
PREPARE rename_stmt FROM @rename_sql;
EXECUTE rename_stmt;
DEALLOCATE PREPARE rename_stmt;

SET @rename_sql = IF(
  EXISTS(SELECT 1 FROM information_schema.tables WHERE table_schema = DATABASE() AND BINARY table_name = 'SupportTeamMember'),
  'RENAME TABLE `SupportTeamMember` TO `supportteammember`', 'DO 0');
PREPARE rename_stmt FROM @rename_sql;
EXECUTE rename_stmt;
DEALLOCATE PREPARE rename_stmt;

SET @rename_sql = IF(
  EXISTS(SELECT 1 FROM information_schema.tables WHERE table_schema = DATABASE() AND BINARY table_name = 'ConversationAssignment'),
  'RENAME TABLE `ConversationAssignment` TO `conversationassignment`', 'DO 0');
PREPARE rename_stmt FROM @rename_sql;
EXECUTE rename_stmt;
DEALLOCATE PREPARE rename_stmt;

SET @rename_sql = IF(
  EXISTS(SELECT 1 FROM information_schema.tables WHERE table_schema = DATABASE() AND BINARY table_name = 'ConversationAssignmentEvent'),
  'RENAME TABLE `ConversationAssignmentEvent` TO `conversationassignmentevent`', 'DO 0');
PREPARE rename_stmt FROM @rename_sql;
EXECUTE rename_stmt;
DEALLOCATE PREPARE rename_stmt;
