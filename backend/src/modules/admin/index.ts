import { Router } from 'express';
import { IModule } from '../module.interface';
import bffAdminRoutes from './routes/bff_admin.route';

const router = Router();
router.use('/api/bff/admin', bffAdminRoutes);

export const AdminModule: IModule = {
  name: 'admin',
  routePrefix: '/',
  router,
};
