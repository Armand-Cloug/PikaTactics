export const LEETIFY_HOME = 'https://leetify.com/';
export const LEETIFY_DEVELOPER = 'https://leetify.com/app/developer';

export const leetifyProfileUrl = (steamId: string) =>
  `https://leetify.com/app/profile/${encodeURIComponent(steamId)}`;

export const leetifyMatchUrl = (gameId: string) =>
  `https://leetify.com/app/match-details/${encodeURIComponent(gameId)}`;
