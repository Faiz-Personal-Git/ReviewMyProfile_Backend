import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import multer from "multer";

const chatUploadDir = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../uploads/chat"
);

fs.mkdirSync(chatUploadDir, { recursive: true });

const IMAGE_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif"]);
const DOC_EXTS = new Set([
    ".pdf",
    ".doc",
    ".docx",
    ".xls",
    ".xlsx",
    ".ppt",
    ".pptx",
    ".txt",
    ".csv",
]);
const ALLOWED_EXTS = new Set([...IMAGE_EXTS, ...DOC_EXTS]);

const BLOCKED_MIMES = new Set([
    "text/html",
    "application/xhtml+xml",
    "image/svg+xml",
    "application/javascript",
    "text/javascript",
]);

const storage = multer.diskStorage({
    destination: (_req, _file, cb) => {
        fs.mkdirSync(chatUploadDir, { recursive: true });
        cb(null, chatUploadDir);
    },
    filename: (_req, file, cb) => {
        const rawExt = path.extname(String(file.originalname || "")).toLowerCase();
        const safeExt = ALLOWED_EXTS.has(rawExt) ? rawExt : ".bin";
        cb(null, `${Date.now()}-${crypto.randomBytes(12).toString("hex")}${safeExt}`);
    },
});

const uploader = multer({
    storage,
    limits: {
        fileSize: 10 * 1024 * 1024, // 10 MB per file
        files: 5,
    },
    fileFilter: (_req, file, cb) => {
        const ext = path.extname(String(file.originalname || "")).toLowerCase();
        const mime = String(file.mimetype || "").toLowerCase();
        if (!ALLOWED_EXTS.has(ext) || BLOCKED_MIMES.has(mime)) {
            const err = new Error(
                "Only images (JPG, PNG, WebP, GIF) and documents (PDF, DOC, DOCX, XLS, XLSX, PPT, PPTX, TXT, CSV) are allowed."
            );
            err.statusCode = 400;
            return cb(err);
        }
        return cb(null, true);
    },
});

export function isImageExtension(filename = "") {
    return IMAGE_EXTS.has(path.extname(String(filename || "")).toLowerCase());
}

export function removeChatAttachmentFile(url = "") {
    try {
        const clean = String(url || "").split("?")[0];
        if (!clean.startsWith("/uploads/chat/")) return;
        const filename = path.basename(clean);
        const fullPath = path.join(chatUploadDir, filename);
        if (fullPath.startsWith(chatUploadDir) && fs.existsSync(fullPath)) {
            fs.unlinkSync(fullPath);
        }
    } catch {
        // Ignore cleanup errors
    }
}

export function receiveChatAttachments(req, res, next) {
    uploader.array("files", 5)(req, res, (error) => {
        if (!error) return next();
        if (error instanceof multer.MulterError) {
            const message =
                error.code === "LIMIT_FILE_SIZE"
                    ? "Each file must be 10 MB or smaller."
                    : error.code === "LIMIT_FILE_COUNT"
                      ? "You can send up to 5 files at once."
                      : "Invalid file upload.";
            return res.status(400).json({ success: false, message });
        }
        if (error.statusCode) {
            return res.status(error.statusCode).json({ success: false, message: error.message });
        }
        return next(error);
    });
}
