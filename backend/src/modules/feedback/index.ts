import { Router } from 'express';
import { IModule } from '../module.interface';
import feedbackRoutes from './routes/feedback.route';

const router = Router();
router.use('/', feedbackRoutes);

export const FeedbackModule: IModule = {
  name: 'feedback',
  routePrefix: '/',
  router,
};
