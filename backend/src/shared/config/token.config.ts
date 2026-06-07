const jwtAccessExpirationSeconds = parseInt(process.env.JWT_ACCESS_EXPIRATION || '900', 10);
const jwtRefreshExpirationSeconds = parseInt(process.env.JWT_REFRESH_EXPIRATION || '2592000', 10);

export const tokenConfig = {
  access: {
    secret: process.env.JWT_SECRET || 'default_access_secret',
    expirationSeconds: jwtAccessExpirationSeconds,
  },

  refresh: {
    secret: process.env.JWT_REFRESH_SECRET || 'default_refresh_secret',
    expirationSeconds: jwtRefreshExpirationSeconds,
  },
};