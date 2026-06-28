import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import sequelize from './config/database.js';
import apiRouter from './routes/api.js';
import { startCronSync, runSync } from './services/syncWorker.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5001;
const HOST = process.env.HOST || '127.0.0.1';

// Middlewares
app.use(cors({
  origin: '*', // In production, restrict to React app origin (e.g. http://localhost:5173)
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'Token', 'Publisher']
}));
app.use(express.json());

// API Routes
app.use('/api', apiRouter);

// Basic health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', time: new Date() });
});

// Database Sync and Server Startup
async function startServer() {
  try {
    console.log('Connecting to SQLite database...');
    await sequelize.authenticate();
    console.log('Database connection established successfully.');

    // Sync database models (creates tables if they do not exist)
    console.log('Syncing database models...');
    await sequelize.sync();
    console.log('Database models synced.');

    // Start background cron job
    startCronSync();

    // Trigger an initial sync on startup to populate database with mock or actual data
    console.log('Running initial sync on startup...');
    runSync().catch(err => {
      console.error('Initial background sync failed:', err);
    });

    app.listen(PORT, HOST, () => {
      console.log(`=================================================`);
      console.log(`🚀 Resume Screening App Backend is running on ${HOST}:${PORT}`);
      console.log(`🔗 Health Check: http://${HOST}:${PORT}/health`);
      console.log(`🔗 API Base: http://${HOST}:${PORT}/api`);
      console.log(`=================================================`);
    });
  } catch (error) {
    console.error('Unable to start the server due to database error:', error);
    process.exit(1);
  }
}

startServer();
