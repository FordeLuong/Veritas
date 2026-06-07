import { Router } from 'express';

export interface IModule {
  name: string;
  routePrefix: string;
  router: Router;
}
