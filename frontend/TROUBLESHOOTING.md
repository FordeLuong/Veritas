# Troubleshooting Guide

## Common Issues and Solutions

### Setup & Installation

#### Issue: `pnpm install` fails
**Solution:**
```bash
# Clear cache
pnpm store prune

# Update pnpm
pnpm install -g pnpm@latest

# Try install again
pnpm install
```

#### Issue: Environment variables not loading
**Solution:**
- Ensure `.env.local` exists (not `.env`)
- Verify `NEXT_PUBLIC_API_URL` is set
- Restart dev server: `pnpm dev`
- Check spelling of variable names

#### Issue: API URL not recognized
**Solution:**
```bash
# Verify in browser console
console.log('API URL:', process.env.NEXT_PUBLIC_API_URL);

# Check .env.local syntax
NEXT_PUBLIC_API_URL=http://localhost:8000/api
```

---

### Development Server Issues

#### Issue: Port 3000 already in use
**Solution:**
```bash
# Use different port
pnpm dev -p 3001

# Or kill the process
# Linux/Mac:
lsof -ti:3000 | xargs kill -9

# Windows:
netstat -ano | findstr :3000
taskkill /PID <PID> /F
```

#### Issue: Hot reload not working
**Solution:**
```bash
# Clear Next.js cache
rm -rf .next

# Restart dev server
pnpm dev
```

#### Issue: TypeScript errors after changes
**Solution:**
```bash
# Rebuild TypeScript
pnpm build

# Check tsconfig.json is valid
cat tsconfig.json | grep -v "//"

# Clear TypeScript cache
rm -rf .next
pnpm dev
```

---

### API Connection Issues

#### Issue: API not connecting
**Solution:**
1. Verify backend is running: `curl http://localhost:8000/api/health`
2. Check `NEXT_PUBLIC_API_URL` is correct
3. Verify CORS headers are set on backend:
   ```
   Access-Control-Allow-Origin: http://localhost:3000
   Access-Control-Allow-Methods: GET, POST, OPTIONS
   Access-Control-Allow-Headers: Content-Type
   ```
4. Try in incognito/private mode
5. Check firewall isn't blocking connection

#### Issue: CORS errors in console
**Solution:**
- Backend must send CORS headers
- Add to backend:
```
Access-Control-Allow-Origin: *
Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS
Access-Control-Allow-Headers: Content-Type, Authorization
```

#### Issue: API timeout errors
**Solution:**
- Increase request timeout in `lib/api/client.ts`
- Check if backend is slow (monitor with backend logs)
- Verify network connection
- Try from different network

#### Issue: 404 errors from API
**Solution:**
- Verify API endpoint path matches backend
- Check backend routing configuration
- Ensure API URL doesn't have trailing slash
- Review API_INTEGRATION.md for correct endpoints

#### Issue: 500 errors from backend
**Solution:**
- Check backend logs for error details
- Verify request format matches schema
- Try request with Postman or curl
- Check backend database connectivity

---

### Feature Issues

#### Extract Feature

**Issue: File upload not working**
- Supported formats: PDF, PNG, JPG, TIFF, BMP
- File size limit: 50MB (default)
- Try uploading smaller file
- Clear browser cache
- Try different file format

**Issue: Processing takes too long**
- Switch to Tesseract for faster processing
- Check backend performance
- Verify network speed
- Try with smaller document

**Issue: Trust score always 0**
- Backend may not be returning data properly
- Check backend OCR engine output
- Verify document quality
- Review backend logs

#### Chat Feature

**Issue: Responses very slow**
- Lower context size/token limit
- Try lower temperature (0.3-0.5)
- Reduce top_k to lower values
- Check backend LLM performance

**Issue: Chat history not saving**
- Clear browser cache
- Check localStorage is enabled
- Verify conversation ID format
- Try clearing DevTools cache

**Issue: Parameters not affecting responses**
- Verify API sends parameters correctly
- Check backend implements parameters
- Try extreme values (0.1, 0.9) to see difference
- Monitor API request in Network tab

#### Compare Feature

**Issue: Similarity always 100% or 0%**
- Verify document content is being sent
- Check if algorithm works correctly
- Try documents with obvious differences
- Review backend comparison logic

**Issue: Differences not showing**
- Paste valid content for both documents
- Check for special characters
- Try simpler test content
- Monitor Network tab for response

#### Audit Feature

**Issue: No metrics displaying**
- Verify backend is tracking metrics
- Check if system has activity
- Try refresh button
- Check backend audit logs

**Issue: Logs empty**
- System needs to process documents first
- Check if logging is enabled in backend
- Verify permissions for reading logs
- Clear backend cache

---

### Theme & Language Issues

#### Issue: Dark mode not persisting
**Solution:**
- Clear localStorage: `localStorage.clear(); location.reload()`
- Check browser supports localStorage
- Verify CSS dark class applied: `document.documentElement.classList.contains('dark')`

#### Issue: Language not changing
**Solution:**
- Click language button in navbar
- Check dropdown menu appears
- Verify localStorage has `veritas-locale` key
- Refresh page to confirm persistence

#### Issue: Translations missing
**Solution:**
- Check `lib/i18n/config.ts` for key
- Verify syntax in translations object
- Use English fallback (in code: `t('key')` returns key if missing)
- Add missing translation to both languages

#### Issue: Colors not changing after switching theme
**Solution:**
```bash
# Clear cache
rm -rf .next

# Verify CSS variables in DevTools:
# Inspect element → Styles → find --background, --foreground, etc.

# Restart dev
pnpm dev
```

---

### Performance Issues

#### Issue: App loads slowly
**Solution:**
1. Check Network tab:
   - Look for slow API calls
   - Check bundle sizes
   - Verify CDN is working
2. Profile with DevTools:
   - Performance tab → Record
   - Find bottlenecks
   - Optimize slow components
3. Reduce API calls:
   - Cache responses where possible
   - Batch requests if backend supports

#### Issue: Sluggish interactions
**Solution:**
- Check CPU usage in DevTools
- Look for unnecessary re-renders
- Use React DevTools Profiler
- Consider memoizing expensive components

#### Issue: High memory usage
**Solution:**
- Check for memory leaks in DevTools
- Clear unused state
- Implement request cancellation
- Monitor with DevTools Memory tab

---

### Build & Deployment Issues

#### Issue: Build fails
**Solution:**
```bash
# Clean and rebuild
rm -rf node_modules .next
pnpm install
pnpm build

# Check for TypeScript errors
pnpm tsc --noEmit

# Check for ESLint errors
pnpm lint
```

#### Issue: Styles missing in production
**Solution:**
- Verify Tailwind CSS configuration
- Check globals.css is imported
- Ensure theme variables in production
- Clear browser cache: `Ctrl+Shift+Delete`

#### Issue: API URL wrong in production
**Solution:**
```bash
# Set environment variable in deployment platform:
NEXT_PUBLIC_API_URL=https://your-api.com/api

# Verify in production:
console.log(process.env.NEXT_PUBLIC_API_URL);
```

#### Issue: Static files not loading
**Solution:**
- Check files in `public/` folder
- Verify file paths are correct
- Check deployment platform serving static files
- Review Next.js public folder documentation

---

### Browser-Specific Issues

#### Issue: App doesn't work in Safari
**Solution:**
- Clear Safari cache
- Disable Extensions
- Check Safari version is recent
- Verify localStorage is enabled

#### Issue: App doesn't work in Firefox
**Solution:**
- Clear Firefox cache
- Disable Enhanced Tracking Protection for local dev
- Check localStorage is enabled
- Verify JavaScript is enabled

#### Issue: Mobile view broken
**Solution:**
- Check viewport meta tag in layout.tsx
- Test in real mobile device or emulator
- Use DevTools mobile emulation
- Verify responsive classes are correct

---

### Console Errors

#### Error: "Cannot read property 'mounted' of undefined"
**Solution:**
- Ensure hook is called in client component (`'use client'`)
- Move hook to component that uses it
- Check hook is used inside component body

#### Error: "Invalid value for CSS variable"
**Solution:**
- Check CSS variable syntax in globals.css
- Verify color values are valid hex/rgb
- Check for typos in variable names
- Review theme configuration

#### Error: "fetch is not defined"
**Solution:**
- Ensure API client is only used in client components
- Add `'use client'` directive
- Check Node.js version in deployment
- Verify polyfill if needed for older browsers

---

### Debugging Tips

#### Enable Debug Logging

Add to API client in `lib/api/client.ts`:
```typescript
private async request<T>(endpoint: string, options = {}) {
  console.log('[API Request]', options.method || 'GET', endpoint);
  try {
    const response = await fetch(url, options);
    console.log('[API Response]', response.status, endpoint);
    return response.json();
  } catch (error) {
    console.error('[API Error]', endpoint, error);
    throw error;
  }
}
```

#### Monitor State Changes

```typescript
useEffect(() => {
  console.log('[v0] State changed:', { messages, loading, error });
}, [messages, loading, error]);
```

#### Check LocalStorage

```javascript
// In browser console:
localStorage.getItem('veritas-theme')      // Check theme
localStorage.getItem('veritas-locale')     // Check language
localStorage.clear()                        // Clear all
```

#### Network Monitoring

1. Open DevTools → Network tab
2. Filter by XHR (XMLHttpRequest)
3. Look for API calls
4. Check request/response headers
5. Verify status codes and payloads

---

### Getting Help

#### If still stuck:

1. **Check the docs:**
   - README.md - Quick start
   - API_INTEGRATION.md - API details
   - DEVELOPMENT.md - Developer guide

2. **Review logs:**
   - Browser console errors
   - Network tab requests/responses
   - Backend API logs
   - Application logs

3. **Isolate the issue:**
   - Test with simple example
   - Check specific component in isolation
   - Verify API directly with curl/Postman
   - Try with different data

4. **Common fixes:**
   ```bash
   # Clear everything and start fresh
   rm -rf node_modules .next
   pnpm install
   pnpm dev
   ```

---

## Quick Reference

### Useful Commands
```bash
pnpm dev              # Start dev
pnpm build            # Build
pnpm start            # Start production
pnpm lint             # Check linting
pnpm tsc --noEmit     # Check TypeScript
```

### File Locations
- API Client: `lib/api/client.ts`
- API Schemas: `lib/api/schemas.ts`
- i18n Config: `lib/i18n/config.ts`
- Global Styles: `app/globals.css`
- Theme Hook: `hooks/use-theme.ts`
- i18n Hook: `hooks/use-i18n.ts`

### Environment Variables
- `NEXT_PUBLIC_API_URL` - Backend API URL (required)

### Important Classes
- `.dark` - Applied to `<html>` element when dark mode active
- CSS variables - All colors defined as `--variable-name`

---

**Last Updated**: 2024  
**For more help**: See README.md, DEPLOYMENT.md, API_INTEGRATION.md, or DEVELOPMENT.md
