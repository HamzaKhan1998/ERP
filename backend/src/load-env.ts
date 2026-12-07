// Loads backend/.env into process.env. Imported first in main.ts so that every module
// (Prisma, JWT settings) sees the values. Variables already set in the shell win.
import { config } from 'dotenv';

config({ quiet: true });
