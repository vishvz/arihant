import { createApp } from './app.js';
import { connectDb } from './lib.js';

for (const key of ['MONGODB_URI', 'JWT_SECRET']) {
  if (!process.env[key]) {
    console.error(`Missing ${key} in server/.env`);
    process.exit(1);
  }
}

await connectDb();
const port = Number(process.env.PORT) || 4000;
createApp().listen(port, '0.0.0.0', () => console.log(`Arihant API on http://localhost:${port}`));
