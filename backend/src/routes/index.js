const express = require('express');
const authRoutes = require('../modules/auth/authRoutes');
const reportRoutes = require('../modules/reports/reportRoutes');

const router = express.Router();
router.use('/auth', authRoutes);
router.use('/reports', reportRoutes);

module.exports = router;
