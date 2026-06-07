# Deployment Guide

## Local Development

### Quick Start

```bash
# 1. Clone and install
pnpm install

# 2. Configure environment
cp .env.example .env.local

# 3. Update .env.local with your backend API URL
# Edit NEXT_PUBLIC_API_URL to point to your running Veritas backend

# 4. Start development server
pnpm dev

# 5. Open http://localhost:3000
```

### Backend API Connection

The frontend expects a running Veritas backend API. Configure the connection via environment variables:

```env
# .env.local
NEXT_PUBLIC_API_URL=http://localhost:8000/api
```

**Important Notes:**
- The API URL must be accessible from the browser
- Ensure CORS is properly configured on the backend
- The backend must implement the endpoints specified in `lib/api/schemas.ts`

## Production Deployment

### Vercel Deployment (Recommended)

```bash
# 1. Push to GitHub
git add .
git commit -m "feat: initial Veritas frontend"
git push origin main

# 2. Import in Vercel Dashboard
# - Go to vercel.com/new
# - Select your GitHub repository
# - Configure environment variables
# - Deploy

# 3. Set Environment Variables in Vercel
# - NEXT_PUBLIC_API_URL: Your production backend API URL
```

### Environment Variables for Production

```env
# Production .env settings
NEXT_PUBLIC_API_URL=https://your-api.com/api
```

### Docker Deployment

```dockerfile
# Dockerfile
FROM node:18-alpine

WORKDIR /app

# Copy package files
COPY package.json pnpm-lock.yaml ./

# Install dependencies
RUN npm install -g pnpm && pnpm install --frozen-lockfile

# Copy application
COPY . .

# Build
RUN pnpm build

# Expose port
EXPOSE 3000

# Start
CMD ["pnpm", "start"]
```

Build and run:
```bash
docker build -t veritas-frontend .
docker run -p 3000:3000 \
  -e NEXT_PUBLIC_API_URL=http://your-backend:8000/api \
  veritas-frontend
```

## Performance Optimization

### Build Analysis

```bash
# Analyze bundle size
pnpm build
# Check the .next/static folder for chunk sizes
```

### Caching Strategy

- **Static assets**: Configured in `next.config.mjs`
- **API responses**: Cached via browser memory (SWR can be added)
- **Theme/Language**: Stored in localStorage for persistence

## Monitoring

### Health Check

The API client includes a health check endpoint:

```typescript
const health = await apiClient.health();
```

Monitor this endpoint to ensure backend connectivity.

### Error Tracking

Consider integrating error tracking services:
- Sentry
- Bugsnag
- LogRocket

Example with Sentry:
```bash
pnpm add @sentry/nextjs
```

## Scaling Considerations

### Current Architecture
- Client-side rendering for interactive features
- Direct API calls to backend
- No caching layer

### Recommendations for Scale
1. Add SWR for smart caching
2. Implement request deduplication
3. Add compression middleware
4. Use CDN for static assets
5. Consider API gateway for rate limiting

## Troubleshooting

### API Connection Issues

1. **CORS Errors**: Ensure backend CORS headers are set correctly
   ```
   Access-Control-Allow-Origin: *
   Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS
   Access-Control-Allow-Headers: Content-Type, Authorization
   ```

2. **Timeout Errors**: Increase request timeout in `lib/api/client.ts`

3. **Authentication**: If backend requires auth, add bearer token handling in API client

### Performance Issues

1. Check Network tab in DevTools for slow requests
2. Verify backend is responding in acceptable time
3. Consider implementing request caching

### Theme/Language Not Persisting

Clear localStorage:
```javascript
localStorage.clear()
location.reload()
```

## Maintenance

### Dependencies

```bash
# Check for updates
pnpm outdated

# Update all dependencies
pnpm up --latest

# Update specific package
pnpm add react@latest
```

### Security Updates

```bash
# Check for vulnerabilities
pnpm audit

# Fix automatically
pnpm audit --fix
```

## Support

For issues or questions:
1. Check the README.md for configuration
2. Review the API schemas in `lib/api/schemas.ts`
3. Check browser console for errors
4. Verify backend API is running and accessible
