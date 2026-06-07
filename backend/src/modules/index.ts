import { AuthModule } from './auth';
import { UserModule } from './user';
import { AdminModule } from './admin';
import { PredictionModule } from './prediction';
import { AnalyticsModule } from './analytics';
import { AIModelsModule } from './ai_models';
import { MediasModule } from './medias';
import { FeedbackModule } from './feedback';


const modules = [
  AuthModule,
  UserModule,
  AdminModule,
  PredictionModule,
  AnalyticsModule,
  AIModelsModule,
  MediasModule,
  FeedbackModule,
];

export const allModules = modules;
