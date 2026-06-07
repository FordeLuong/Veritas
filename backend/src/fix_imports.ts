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

const sharedFolders = ['middlewares', 'utils', 'errors', 'constants', 'types', 'config'];

walk(baseDir, filePath => {
  let content = fs.readFileSync(filePath, 'utf-8');
  let original = content;

  sharedFolders.forEach(folder => {
    // Regex matches from "../folder/" or "../../folder/" or "./folder/" but NOT "@shared/folder/"
    const regex = new RegExp(`from\\s+['"](?!\\@shared)\\.*\\/${folder}\\/(.*)['"]`, 'g');
    content = content.replace(regex, `from "@shared/${folder}/$1"`);
  });
  
  // Specific fix for shared services
  const services = ['database', 'config', 'email', 'geminiAI', 'token'];
  services.forEach(service => {
      const regex = new RegExp(`from\\s+['"](?!\\@shared)\\.*\\/services\\/${service}\\.service['"]`, 'g');
      content = content.replace(regex, `from "@shared/services/${service}.service"`);
  });

  if (content !== original) {
    fs.writeFileSync(filePath, content);
    console.log(`Updated imports in ${filePath}`);
  }
});
