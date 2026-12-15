
import mongoose from "mongoose";
import { protectContactData } from "../utils/contactDataEncryption.js";

const businessSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        businessName: {
            type: String,
            required: [true, "Business name is required"],
            trim: true
        },

        businessCategory: {
            type: String,
            trim: true,
            default: ""
        },

        businessEmail: {
            type: String,
            lowercase: true,
            trim: true,
            default: ""
        },

        businessPhone: {
            type: String,
            trim: true,
            default: ""
        },

        businessPhoneCountryCode: { type: String, trim: true, default: "+91", maxlength: 128 },

        website: {
            type: String,
            trim: true,
            default: ""
        },

        logo: {
            type: String,
            default: ""
        },

        googleReviewUrl: {
            type: String,
            trim: true,
            default: ""
        },

        googlePlaceId: {
            type: String,
            trim: true,
            default: ""
        },

        address: {
            addressLine1: { type: String, trim: true, default: "" },
            addressLine2: { type: String, trim: true, default: "" },
            city: { type: String, trim: true, default: "" },
            state: { type: String, trim: true, default: "" },
            country: { type: String, trim: true, default: "India" },
            postalCode: { type: String, trim: true, default: "" }
        },

        status: {
            type: String,
            enum: ["active", "inactive", "blocked","deleted"],
            default: "active"
        }
    },
    {
        timestamps: true
    }
);

protectContactData(businessSchema);

const Business = mongoose.model("Business", businessSchema);

export default Business;
