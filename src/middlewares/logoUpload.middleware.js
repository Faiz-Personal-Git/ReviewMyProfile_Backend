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

const resumeUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 12 * 1024 * 1024, files: 1 },
    fileFilter: (req, file, callback) => {
        if (file.mimetype !== "application/pdf") {
            const error = new Error("Upload a PDF file for your resume.");
            error.statusCode = 400;
            return callback(error);
        }
        callback(null, true);
    }
});

export const receiveResumeUpload = (req, res, next) => resumeUpload.single("resume")(req, res, (error) => {
    if (!error) return next();
    if (error instanceof multer.MulterError) {
        const message = error.code === "LIMIT_FILE_SIZE" ? "Resume PDF must be 12 MB or smaller." : "Upload one PDF file at a time.";
        return res.status(400).json({ success: false, message });
    }
    return next(error);
});

const businessDocumentMimeTypes = new Set([
    "application/pdf",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-powerpoint",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "image/jpeg",
    "image/png"
]);

const businessDocumentUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 15 * 1024 * 1024, files: 1 },
    fileFilter: (req, file, callback) => {
        if (!businessDocumentMimeTypes.has(file.mimetype)) {
            const error = new Error("Upload a PDF, Word, PowerPoint, Excel, JPG, or PNG document.");
            error.statusCode = 400;
            return callback(error);
        }
        callback(null, true);
    }
});

export const receiveBusinessDocumentUpload = (req, res, next) => businessDocumentUpload.single("document")(req, res, (error) => {
    if (!error) return next();
    if (error instanceof multer.MulterError) {
        const message = error.code === "LIMIT_FILE_SIZE" ? "Document must be 15 MB or smaller." : "Upload one document file at a time.";
        return res.status(400).json({ success: false, message });
    }
    return next(error);
});
