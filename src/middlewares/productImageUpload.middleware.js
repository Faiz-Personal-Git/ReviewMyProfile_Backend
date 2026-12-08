import multer from "multer";

const acceptedTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const uploader = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024, files: 10 },
    fileFilter: (req, file, callback) => {
        if (!acceptedTypes.has(file.mimetype)) {
            const error = new Error("Upload JPG, PNG, or WebP product images.");
            error.statusCode = 400;
            return callback(error);
        }
        callback(null, true);
    }
});

export function receiveProductImages(req, res, next) {
    uploader.array("images", 10)(req, res, (error) => {
        if (!error) return next();
        if (error instanceof multer.MulterError) {
            const message = error.code === "LIMIT_FILE_SIZE"
                ? "Each product image must be 5 MB or smaller."
                : "Upload up to 10 product images per batch.";
            return res.status(400).json({ success: false, message });
        }
        if (error.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
        return next(error);
    });
}
