import { Application } from 'express';
import { IModule } from './module.interface';

export class ModuleLoader {
  private app: Application;
  private modules: IModule[] = [];

  constructor(app: Application) {
    this.app = app;
  }

  public registerModule(module: IModule): void {
    // Default to true unless explicitly set to 'false'
    const envKey = `ENABLE_MODULE_${module.name.toUpperCase()}`;
    const isEnabled = process.env[envKey] !== 'false';

    if (isEnabled) {
      this.app.use(module.routePrefix, module.router);
      this.modules.push(module);
      console.log(`[ModuleLoader] Loaded module: ${module.name} at ${module.routePrefix}`);
    } else {
      console.log(`[ModuleLoader] Module ${module.name} is disabled.`);
    }
  }

  public registerModules(modules: IModule[]): void {
    modules.forEach(mod => this.registerModule(mod));
  }

  public getLoadedModules(): string[] {
    return this.modules.map(m => m.name);
  }
}
