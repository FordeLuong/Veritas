import { Router } from 'express';
import { IModule } from '../module.interface';
import { predictionRoutes } from './routes/prediction.route';
import { predictionHistoryRouter } from './routes/prediction_history.route';
import { adminPredictionHistoryRouter } from './routes/admin_prediction_history.route';
import bffPredictionRoutes from './routes/bff_prediction.route';

const router = Router();
// These routes already contain their full path (e.g., /api/predictions)
router.use('/', predictionRoutes);
router.use('/', predictionHistoryRouter);
router.use('/', adminPredictionHistoryRouter);
router.use('/api/bff/predict', bffPredictionRoutes); // bffPredictionRoutes uses relative paths internally

export const PredictionModule: IModule = {
  name: 'prediction',
  routePrefix: '/',
  router,
};
