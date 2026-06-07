import dotenv from "dotenv";
dotenv.config();
import express from "express";
import path from "path";
import cookieParser from "cookie-parser";
import Fingerprint from 'express-fingerprint';
import compression from 'compression';
import helmet from 'helmet';

import { errorHandlerMiddleware } from "./shared/middlewares/errorHandler.middleware";
import { corsMiddleware } from "./shared/middlewares/cors.middleware";
import { configureViewEngine } from "./shared/config/viewEngine";
import { apiLimiter } from "./shared/middlewares/rateLimiter.middleware";
import "./shared/utils/redis.util";
import { startSchedulers } from "./shared/utils/scheduler.util";

import swaggerUi from "swagger-ui-express";
import swaggerJSDoc from "swagger-jsdoc";
import { options as swaggerOptions } from "../swaggerConfig.js";

import { ModuleLoader } from './modules/moduleLoader';
import { allModules } from './modules';

const swaggerSpec = swaggerJSDoc(swaggerOptions);
const app = express();
app.set("trust proxy", 1);

app.use(corsMiddleware);
app.use(helmet()); // Security Headers
app.use(compression()); // Gzip Compression

app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ extended: true, limit: "50mb" }));
app.use(cookieParser());
app.use((Fingerprint as any)({
  parameters: [
    (Fingerprint as any).useragent,
    (Fingerprint as any).geoip,
  ]
}));

// --- Swagger Routes (disabled in production for security) ---
if (process.env.NODE_ENV !== 'production') {
  app.get('/api-docs.json', (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.send(swaggerSpec);
  });

  app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(undefined, {
    swaggerUrl: '/api-docs.json',
    swaggerOptions: { tryItOutEnabled: true }
  }));

} else {
  app.use("/api-docs", (req, res) => {
    res.status(404).json({ message: "Not found" });
  });
}

app.get("/test", (req, res) => {
  configureViewEngine(app);
  res.render("test");
});

// 1. Middleware phục vụ file tĩnh
app.get("/healthz", (_req, res) => {
  res.status(200).json({
    status: "ok",
    service: "backend-bff",
    uptime: process.uptime(),
  });
});

const publicDirectory = path.join(__dirname, "..", "public");
app.use('/public', express.static(publicDirectory));

// Serve from src/public where uploaded files are physically saved by media utils
const srcPublicDirectory = path.join(__dirname, "public");
app.use('/public', express.static(srcPublicDirectory));

const datasetDirectory = path.join(__dirname, "..", "public", "dataset");
app.use('/public/dataset', express.static(datasetDirectory));

app.use(apiLimiter);

// 2. Load Modules Dynamically
const moduleLoader = new ModuleLoader(app);
moduleLoader.registerModules(allModules);

// 3. Middleware xử lý lỗi cuối cùng
app.use(errorHandlerMiddleware);

// 4. Start Scheduled Tasks
startSchedulers();

export default app;
