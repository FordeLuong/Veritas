import { Router } from 'express';
import { IModule } from '../module.interface';
import aiModelsRoutes from './routes/ai_models.route';

const router = Router();
router.use('/', aiModelsRoutes);

export const AIModelsModule: IModule = {
  name: 'ai_models',
  routePrefix: '/',
  router,
};
