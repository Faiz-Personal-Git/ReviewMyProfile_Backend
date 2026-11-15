import mongoose from "mongoose";
import Business from "../models/business.model.js";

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

export const createBusiness = async (req, res, next) => {
    try {
        const { businessName } = req.body;

        if (typeof businessName !== "string" || !businessName.trim()) {
            return res.status(400).json({ success: false, message: "Business name is required" });
        }

        const business = await Business.create({
            ...pickBusinessFields(req.body),
            businessName: businessName.trim(),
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

        if (updates.businessName !== undefined) {
            if (typeof updates.businessName !== "string" || !updates.businessName.trim()) {
                return res.status(400).json({ success: false, message: "Business name cannot be empty" });
            }
            updates.businessName = updates.businessName.trim();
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
