const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const {
    csrfProtection,
    ensureCsrfToken,
    loginRateLimit
} = require('../middleware/securityMiddleware');

router.get('/csrf', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({
        success: true,
        csrfToken: ensureCsrfToken(req)
    });
});
router.post('/login', loginRateLimit, csrfProtection, authController.login);
router.get('/me', authController.me);
router.post('/logout', csrfProtection, authController.logout);

module.exports = router;
