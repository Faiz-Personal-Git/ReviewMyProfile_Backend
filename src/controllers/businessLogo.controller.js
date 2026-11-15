import { randomBytes } from "node:crypto";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import Business from "../models/business.model.js";
import { getOwnedGoogleReviewOrder } from "./googleReviewDashboard.controller.js";

const logoDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../uploads/logos");

async function removeStoredLogo(logoPath) {
    if (typeof logoPath !== "string" || !logoPath.startsWith("/uploads/logos/")) return;
    const filename = path.basename(logoPath);
    if (!filename || filename === "." || filename === "..") return;
    await unlink(path.join(logoDirectory, filename)).catch(() => {});
}

export async function uploadBusinessLogo(req, res, next) {
    let writtenPath = "";
    try {
        if (!req.file) return res.status(400).json({ success: false, message: "Choose a logo image to upload." });
        const order = await getOwnedGoogleReviewOrder(req.user.id);
        if (!order?.businessId) return res.status(400).json({ success: false, message: "Save your business details before uploading a logo." });
        const business = await Business.findOne({ _id: order.businessId, userId: req.user.id, status: "active" });
        if (!business) return res.status(404).json({ success: false, message: "Business profile was not found." });

        const compressedImage = await sharp(req.file.buffer, { limitInputPixels: 40_000_000 })
            .rotate()
            .resize({ width: 1000, height: 1000, fit: "inside", withoutEnlargement: true })
            .webp({ quality: 80, effort: 4 })
            .toBuffer();
        await mkdir(logoDirectory, { recursive: true });
        const filename = `${randomBytes(16).toString("hex")}.webp`;
        writtenPath = path.join(logoDirectory, filename);
        await writeFile(writtenPath, compressedImage, { flag: "wx" });

        const previousLogo = business.logo;
        business.logo = `/uploads/logos/${filename}`;
        await business.save();
        if (previousLogo !== business.logo) await removeStoredLogo(previousLogo);

        return res.status(200).json({
            success: true,
            message: "Logo uploaded and compressed successfully.",
            data: { logo: business.logo, format: "webp", bytes: compressedImage.length }
        });
    } catch (error) {
        if (writtenPath) await unlink(writtenPath).catch(() => {});
        if (error.name === "Error" && /unsupported image format|Input buffer contains|pixel limit/i.test(error.message)) {
            error.statusCode = 400;
            error.message = "This image could not be processed. Choose a valid JPG, PNG, or WebP file.";
        }
        next(error);
    }
}
