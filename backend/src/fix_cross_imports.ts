import fs from 'fs';
import path from 'path';

const baseDir = 'd:/DoAnTotNghiep/Veritas/backend/src';

function walk(dir: string, callback: (filePath: string) => void) {
  fs.readdirSync(dir).forEach(file => {
    const filePath = path.join(dir, file);
    if (fs.statSync(filePath).isDirectory()) {
      walk(filePath, callback);
    } else if (file.endsWith('.ts')) {
      callback(filePath);
    }
  });
}

const moduleNames = ['auth', 'user', 'admin', 'prediction', 'analytics', 'ai_models', 'medias', 'feedback', 'public'];

walk(baseDir, filePath => {
  let content = fs.readFileSync(filePath, 'utf-8');
  let original = content;

  // Fix imports from other modules
  // Example: from "../../auth/services/auth.service" -> "@modules/auth/services/auth.service"
  moduleNames.forEach(mod => {
      // Matches imports pointing to another module's subfolders
      const regex = new RegExp(`from\\s+['"](?!\\@modules)\\.*\\/${mod}\\/(.*)['"]`, 'g');
      content = content.replace(regex, `from "@modules/${mod}/$1"`);
  });

  // Also fix imports that were originally pointing to controllers/services/models which are now inside modules
  // This is tricky without knowing which file belongs where, but I can use a list of common ones.
  const serviceToModule: Record<string, string> = {
      'auth': 'auth',
      'user': 'user',
      'prediction': 'prediction',
      'analytics': 'analytics',
      'ai_models': 'ai_models',
      'media': 'medias',
      'feedback': 'feedback'
  };
  
  Object.entries(serviceToModule).forEach(([svc, mod]) => {
      const regex = new RegExp(`from\\s+['"](?!\\@modules)\\.*\\/services\\/${svc}\\.service['"]`, 'g');
      content = content.replace(regex, `from "@modules/${mod}/services/${svc}.service"`);
  });

  if (content !== original) {
    fs.writeFileSync(filePath, content);
    console.log(`Updated cross-module imports in ${filePath}`);
  }
});
