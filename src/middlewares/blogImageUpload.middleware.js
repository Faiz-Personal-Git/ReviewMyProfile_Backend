import multer from "multer";

const uploader = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024, files: 1 },
    fileFilter: (req, file, callback) => {
        if (!["image/jpeg", "image/png", "image/webp"].includes(file.mimetype)) {
            const error = new Error("Upload a JPG, PNG, or WebP blog image.");
            error.statusCode = 400;
            return callback(error);
        }
        callback(null, true);
    },
});

export function receiveBlogImage(req, res, next) {
    uploader.single("image")(req, res, (error) => {
        if (!error) return next();
        if (error instanceof multer.MulterError) {
            const message = error.code === "LIMIT_FILE_SIZE" ? "Blog image must be 5 MB or smaller." : "Upload one blog image at a time.";
            return res.status(400).json({ success: false, message });
        }
        if (error.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
        return next(error);
    });
}
