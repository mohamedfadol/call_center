-- Expand only: retain the legacy unique index until all consumers are scoped.
CREATE UNIQUE INDEX `pbx_calls_scoped_identity_uq`
ON `pbx_calls` (`pbxServerId`, `provider`, `providerCallId`);
