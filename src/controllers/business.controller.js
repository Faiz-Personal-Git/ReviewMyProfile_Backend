import mongoose from "mongoose";
import Business from "../models/business.model.js";
import { isValidHttpUrl } from "../middlewares/security.middleware.js";

const businessFields = [
    "businessName",
    "businessCategory",
    "businessEmail",
    "businessPhone",
    "website",
    "logo",
    "googleReviewUrl",
    "googlePlaceId",
    "address"
];

const isAdmin = (req) => req.user?.role === "admin";

const businessAccessFilter = (req) => ({
    ...(isAdmin(req) ? {} : { userId: req.user.id }),
    status: { $ne: "deleted" }
});

const pickBusinessFields = (body) => Object.fromEntries(
    businessFields
        .filter((field) => body[field] !== undefined)
        .map((field) => [field, body[field]])
);

function validateBusinessFields(fields) {
    if (fields.businessName !== undefined) {
        if (typeof fields.businessName !== "string" || !fields.businessName.trim() || fields.businessName.trim().length > 160) {
            return "Business name must be between 1 and 160 characters.";
        }
        fields.businessName = fields.businessName.trim();
    }
    for (const urlField of ["website", "googleReviewUrl"]) {
        if (fields[urlField] !== undefined && !isValidHttpUrl(fields[urlField])) {
            return `${urlField === "website" ? "Website" : "Google review link"} must be a valid http:// or https:// URL.`;
        }
    }
    if (fields.logo !== undefined) {
        if (typeof fields.logo !== "string" || (fields.logo.trim() && !fields.logo.trim().startsWith("/uploads/logos/") && !isValidHttpUrl(fields.logo))) {
            return "Logo must be a valid image path or URL.";
        }
    }
    return null;
}

export const createBusiness = async (req, res, next) => {
    try {
        const { businessName } = req.body;

        if (typeof businessName !== "string" || !businessName.trim()) {
            return res.status(400).json({ success: false, message: "Business name is required" });
        }

        const fields = pickBusinessFields(req.body);
        fields.businessName = businessName.trim();
        const validationError = validateBusinessFields(fields);
        if (validationError) {
            return res.status(400).json({ success: false, message: validationError });
        }

        const business = await Business.create({
            ...fields,
            userId: req.user.id
        });

        return res.status(201).json({
            success: true,
            message: "Business created successfully",
            data: business
        });
    } catch (error) {
        return next(error);
    }
};

export const getBusinesses = async (req, res, next) => {
    try {
        const businesses = await Business.find(businessAccessFilter(req)).sort({ createdAt: -1 });

        return res.status(200).json({ success: true, count: businesses.length, data: businesses });
    } catch (error) {
        return next(error);
    }
};

export const getBusinessById = async (req, res, next) => {
    try {
        const { id } = req.params;

        if (!mongoose.isValidObjectId(id)) {
            return res.status(400).json({ success: false, message: "Invalid business ID" });
        }

        const business = await Business.findOne({ _id: id, ...businessAccessFilter(req) });

        if (!business) {
            return res.status(404).json({ success: false, message: "Business not found" });
        }

        return res.status(200).json({ success: true, data: business });
    } catch (error) {
        return next(error);
    }
};

export const updateBusiness = async (req, res, next) => {
    try {
        const { id } = req.params;

        if (!mongoose.isValidObjectId(id)) {
            return res.status(400).json({ success: false, message: "Invalid business ID" });
        }

        const updates = pickBusinessFields(req.body);
        if (Object.keys(updates).length === 0) {
            return res.status(400).json({ success: false, message: "At least one valid field is required for update" });
        }

        const validationError = validateBusinessFields(updates);
        if (validationError) {
            return res.status(400).json({ success: false, message: validationError });
        }

        const business = await Business.findOneAndUpdate(
            { _id: id, ...businessAccessFilter(req) },
            { $set: updates },
            { new: true, runValidators: true }
        );

        if (!business) {
            return res.status(404).json({ success: false, message: "Business not found" });
        }

        return res.status(200).json({ success: true, message: "Business updated successfully", data: business });
    } catch (error) {
        return next(error);
    }
};

export const deleteBusiness = async (req, res, next) => {
    try {
        const { id } = req.params;

        if (!mongoose.isValidObjectId(id)) {
            return res.status(400).json({ success: false, message: "Invalid business ID" });
        }

        const business = await Business.findOneAndUpdate(
            { _id: id, ...businessAccessFilter(req) },
            { $set: { status: "deleted" } },
            { new: true, runValidators: true }
        );

        if (!business) {
            return res.status(404).json({ success: false, message: "Business not found" });
        }

        return res.status(200).json({ success: true, message: "Business deleted successfully" });
    } catch (error) {
        return next(error);
    }
};
