import { configuration } from "../config/configuration.js";

export const notFound = (req, res, next) => {
    res.status(404).json({
        success: false,
        message: "Route not found"
    });
};

export const errorHandler = (err, req, res, next) => {
    const isDev = configuration.node_env === "development";

    if (err instanceof SyntaxError && err.status === 400 && "body" in err) {
        return res.status(400).json({
            success: false,
            message: "Invalid JSON payload."
        });
    }

    if (err.type === "entity.too.large" || err.status === 413) {
        return res.status(413).json({
            success: false,
            message: "Request payload is too large."
        });
    }

    if (err.name === "CastError") {
        return res.status(400).json({
            success: false,
            message: "Invalid identifier."
        });
    }

    console.error(err);

    const statusCode = Number.isInteger(err.statusCode) && err.statusCode >= 400 && err.statusCode < 600
        ? err.statusCode
        : 500;
    const isServerError = statusCode >= 500;
    const message = isServerError && !isDev
        ? "Internal Server Error"
        : (err.message || "Internal Server Error");

    res.status(statusCode).json({
        success: false,
        message,
        ...(isDev && {
            stack: err.stack
        })
    });
};
