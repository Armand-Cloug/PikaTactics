import 'server-only';

/** Configuration serveur lue à l'exécution (jamais intégrée au bundle client). */
export const serverConfig = {
  apiInternalUrl: process.env.API_INTERNAL_URL ?? 'http://api:4000',
  appVersion: process.env.APP_VERSION ?? process.env.npm_package_version ?? '0.1.0',
  collabPublicUrl: process.env.COLLAB_PUBLIC_URL || null,
};
