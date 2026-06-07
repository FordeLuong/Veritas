export const refreshTokenCookieConfig = {
    httpOnly: true,        // Prevent JavaScript access (XSS protection)
    secure: process.env.NODE_ENV === 'production',  // HTTPS only in production
    sameSite: 'lax' as const,  // Allow cross-origin for mobile apps, still protects against CSRF
    path: '/',             // Root path ensures consistency across all sub-versions of API
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days in milliseconds
};
