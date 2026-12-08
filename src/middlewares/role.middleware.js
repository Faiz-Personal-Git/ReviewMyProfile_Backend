
const authorizeAdmin = (req, res, next) => {
    if (req.user?.role !== "admin") {
        return res.status(403).json({
            success: false,
            message: "Access denied. Admin permission required."
        });
    }

    next();
};

const authorizeSuperAdmin = (req, res, next) => {
    if (req.user?.role !== "superadmin") {
        return res.status(403).json({
            success: false,
            message: "Access denied. Super Admin permission required."
        });
    }

    next();
};

export { authorizeAdmin, authorizeSuperAdmin };
