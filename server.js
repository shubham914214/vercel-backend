const express = require('express');
const path = require('path');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
require('dotenv').config();

const authRoutes = require('./routes/auth');
const adminRoutes = require('./routes/admin');
const internshipApplicationRoutes = require('./routes/internshipApplication');
const internshipCatalogRoutes = require('./routes/internshipCatalog');
const siteContentRoutes = require('./routes/siteContent');
const internshipDomainRoutes = require('./routes/internshipDomains');
const assignmentRoutes = require('./routes/assignment');
const educationCourseRoutes = require('./routes/educationCourses');
const chatRoutes = require('./routes/chat');
const ChatMessage = require('./models/ChatMessage');
const EmailVerification = require('./models/EmailVerification');

const app = express();
const frontendBuildPath = path.join(__dirname, '../frontend/dist');
const mongoUri = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/internship_website';
let databaseConnectionPromise;
const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

if (process.env.NODE_ENV === 'production' && !process.env.MONGO_URI) {
  throw new Error('MONGO_URI must be configured in production.');
}
if (process.env.NODE_ENV === 'production' && !process.env.CORS_ORIGIN) {
  throw new Error('CORS_ORIGIN must explicitly list the production web origin.');
}
if (process.env.COOKIE_SAME_SITE === 'none' && process.env.NODE_ENV !== 'production') {
  throw new Error('SameSite=None cookies require production HTTPS.');
}
if (process.env.COOKIE_SAME_SITE && !['strict', 'lax', 'none'].includes(process.env.COOKIE_SAME_SITE)) {
  throw new Error('COOKIE_SAME_SITE must be strict, lax, or none.');
}

if (process.env.TRUST_PROXY === '1') {
  app.set('trust proxy', 1);
}

app.disable('x-powered-by');
app.use(helmet({
  contentSecurityPolicy: process.env.NODE_ENV === 'production' ? {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      scriptSrcAttr: ["'none'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:', 'https:'],
      fontSrc: ["'self'", 'data:'],
      connectSrc: ["'self'", ...allowedOrigins],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      frameAncestors: ["'none'"],
      frameSrc: ["'self'", 'blob:'],
      formAction: ["'self'"],
      upgradeInsecureRequests: [],
    },
  } : false,
}));
app.use(express.json({ limit: '32kb', strict: true }));
app.use(express.urlencoded({ extended: false, limit: '32kb', parameterLimit: 50 }));
app.use(cookieParser());
app.use(cors({
  credentials: true,
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    return callback(new Error('Origin is not allowed by CORS.'));
  },
}));
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  return next();
});

const connectToDatabase = () => {
  if (mongoose.connection.readyState === 1) return Promise.resolve();
  if (!databaseConnectionPromise) {
    databaseConnectionPromise = mongoose.connect(mongoUri)
      .then(async () => {
        await ChatMessage.createIndexes();
        await EmailVerification.createIndexes();
      })
      .catch((error) => {
        databaseConnectionPromise = null;
        throw error;
      });
  }
  return databaseConnectionPromise;
};

app.use('/api', async (req, res, next) => {
  try {
    await connectToDatabase();
    return next();
  } catch (error) {
    console.error('Database connection failed:', error.message);
    return res.status(503).json({ message: 'The database is temporarily unavailable.' });
  }
});

app.get('/api/health', (req, res) => {
  const databaseReady = mongoose.connection.readyState === 1;
  return res.status(databaseReady ? 200 : 503).json({ status: databaseReady ? 'ok' : 'unavailable' });
});

// Routes middleware
app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/internships', internshipApplicationRoutes);
app.use('/api/internship-catalog', internshipCatalogRoutes);
app.use('/api/site-content', siteContentRoutes);
app.use('/api/internship-domains', internshipDomainRoutes);
app.use('/api/assignments', assignmentRoutes);
app.use('/api/education-courses', educationCourseRoutes);

app.use('/api', (req, res) => res.status(404).json({ message: 'API endpoint not found.' }));

app.use((error, req, res, next) => {
  if (res.headersSent) {
    return next(error);
  }
  if (error.type === 'entity.too.large') {
    return res.status(413).json({ message: 'Request body is too large.' });
  }
  if (error.message === 'Origin is not allowed by CORS.') {
    return res.status(403).json({ message: 'Origin is not allowed.' });
  }
  console.error('Request failed:', error.message);
  return res.status(500).json({ message: 'An unexpected server error occurred.' });
});

// Serve the built frontend only after API routes and errors are handled.
app.use(express.static(frontendBuildPath, {
  dotfiles: 'deny',
  index: false,
  maxAge: process.env.NODE_ENV === 'production' ? '1d' : 0,
  etag: true,
}));

app.use((req, res, next) => {
  if (req.path.startsWith('/api')) {
    return next();
  }

  res.sendFile(path.join(frontendBuildPath, 'index.html'));
});

const PORT = process.env.PORT || 5000;
if (require.main === module) {
  connectToDatabase()
    .then(() => app.listen(PORT, () => console.log(`Server running on port ${PORT}`)))
    .catch((error) => {
      console.error('Database connection failed:', error.message);
      process.exit(1);
    });
}

module.exports = app;
