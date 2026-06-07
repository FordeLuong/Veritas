import { Router } from 'express';
import { IModule } from '../module.interface';
import analyticsRoutes from './routes/analytics.route';
import auditRoutes from './routes/audit.route';
// import reportRoutes from './routes/report.route';

const router = Router();
router.use('/api/bff/analytics', analyticsRoutes);
router.use('/', auditRoutes);
// router.use('/api/reports', reportRoutes);

export const AnalyticsModule: IModule = {
  name: 'analytics',
  routePrefix: '/',
  router,
};
