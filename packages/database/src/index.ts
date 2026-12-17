export { createDatabaseClient, type Database, type DatabaseOptions } from './client';
export {
  Prisma,
  PlatformRole,
  ProfileVisibility,
  TeamRole,
  Locale,
  StrategySide,
  StrategyStatus,
  MapExtractionStatus,
} from './generated/prisma/client';
export type {
  AuditLog,
  GameMap,
  MapExtractionJob,
  Session,
  Strategy,
  Team,
  TeamMember,
  User,
  UserPreference,
} from './generated/prisma/client';
