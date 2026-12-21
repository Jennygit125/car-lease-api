import 'reflect-metadata'; 
import express, { Application, Request, Response } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import morgan from 'morgan';
import rateLimit from 'express-rate-limit';
import dotenv from 'dotenv';
import swaggerUi from 'swagger-ui-express';
import fs from 'fs';
import path from 'path';
import process from 'process';

// Importing Data Source, Jobs, and Routes
import { AppDataSource } from '././db/datasource';
import { startBookingStatusScheduler } from '././jobs/bookingScheduler';
import apiRouter from '././routes/routes';

dotenv.config();

const app: Application = express();
app.use(express.json({
  verify: (req: Request & { rawBody?: Buffer }, _res, buf) => {
    req.rawBody = Buffer.from(buf);
  },
}));
app.use(express.urlencoded({ extended: true }));
const PORT = Number(process.env.PORT || 3000);


let httpServer: ReturnType<Application['listen']> | null = null;

const connectWithRetry = async (): Promise<void> => {
  if (AppDataSource.isInitialized) return;
  try {
    await AppDataSource.initialize();
    console.log('Data Source has been initialized!');
    return;
  } catch (err) {
    console.error('Error during Data Source initialization, retrying in 5s...', err);
    await new Promise((resolve) => setTimeout(resolve, 5000));
    return connectWithRetry();
  }
};

// --- Security & Utility Middlewares ---
app.use(helmet());
const allowedOrigins = (process.env.CORS_ORIGINS || '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);
app.use(cors({
  origin: allowedOrigins.length
    ? (origin, callback) => callback(null, !origin || allowedOrigins.includes(origin))
    : false,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'],
}));
app.use(morgan('dev'));

app.use(rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { status: 'fail', message: 'Too many requests, please try again later.' }
}));

//Swagger
const swaggerPath = path.join(process.cwd(), 'swagger.json');

if (process.env.NODE_ENV !== 'production' && fs.existsSync(swaggerPath)) {
  const swaggerDocument = JSON.parse(fs.readFileSync(swaggerPath, 'utf-8'));
  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));
}

// --- Routes ---
app.use('/', apiRouter);

app.get('/health', (_req: Request, res: Response) => {
  res.status(200).json({
    status: 'success',
    message: 'AutoLease API is live.',
    database: AppDataSource.isInitialized ? 'connected' : 'disconnected',
  });
});


// --- Server & Database Initialization ---
export const start = async () => {
  if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET is required');
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');

  await connectWithRetry();
  startBookingStatusScheduler();
  httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
};

const shutdown = async (signal: string) => {
  console.log(`Received ${signal}; shutting down`);
  if (httpServer) await new Promise<void>((resolve) => httpServer!.close(() => resolve()));
  if (AppDataSource.isInitialized) await AppDataSource.destroy();
  process.exit(0);
};

process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));

if (process.env.NODE_ENV !== 'test') {
  start().catch((error) => {
    console.error('Server startup failed:', error);
    process.exit(1);
  });
}

export { app };