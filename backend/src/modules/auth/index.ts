import { Router } from 'express';
import { IModule } from '../module.interface';
import authRoutes from './routes/auth.route';

const router = Router();
// authRoutes already has /api/auth in its paths
router.use('/', authRoutes);

export const AuthModule: IModule = {
  name: 'auth',
  routePrefix: '/',
  router,
};
