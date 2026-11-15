import multer from "multer";

const allowedMimeTypes = new Set(["image/jpeg", "image/png", "image/webp"]);

const logoUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024, files: 1 },
    fileFilter: (req, file, callback) => {
        if (!allowedMimeTypes.has(file.mimetype)) {
            const error = new Error("Upload a JPG, PNG, or WebP image.");
            error.statusCode = 400;
            return callback(error);
        }
        callback(null, true);
    }
});

export default logoUpload;

function receiveImageUpload(fieldName) {
    return (req, res, next) => logoUpload.single(fieldName)(req, res, (error) => {
        if (!error) return next();
        if (error instanceof multer.MulterError) {
            const message = error.code === "LIMIT_FILE_SIZE" ? "Logo image must be 5 MB or smaller." : "Upload one image file at a time.";
            return res.status(400).json({ success: false, message });
        }
        return next(error);
    });
}

export const receiveLogoUpload = receiveImageUpload("logo");
export const receiveProfilePhotoUpload = receiveImageUpload("photo");
export const receiveSafetyTagPhotoUpload = receiveImageUpload("photo");
