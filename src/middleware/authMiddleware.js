exports.requireAdmin = (req, res, next) => {
    if (!req.session || !req.session.admin) {
        if (req.originalUrl.startsWith('/api/')) {
            return res.status(401).json({
                success: false,
                message: 'Unauthorized. Please login first.'
            });
        }
        return res.redirect('/login');
    }
    next();
};
