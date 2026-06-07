import { Router } from 'express';
import { IModule } from '../module.interface';
import mediasRoutes from './routes/medias.route';

const router = Router();
router.use('/', mediasRoutes);

export const MediasModule: IModule = {
  name: 'medias',
  routePrefix: '/',
  router,
};
