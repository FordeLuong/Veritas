import { Router } from 'express';
import { IModule } from '../module.interface';
import bffUserRoutes from './routes/bff_user.route';
import userRoutes from './routes/user.route';

const router = Router();
router.use('/api/bff/user', bffUserRoutes);
router.use('/api/user', userRoutes);

export const UserModule: IModule = {
  name: 'user',
  routePrefix: '/',
  router,
};
