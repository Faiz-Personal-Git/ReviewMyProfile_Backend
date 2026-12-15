
import mongoose from "mongoose";
import { protectContactData } from "../utils/contactDataEncryption.js";

const shippingAddressSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        fullName: {
            type: String,
            required: [true, "Full name is required"],
            trim: true
        },

        phone: {
            type: String,
            required: [true, "Phone number is required"],
            trim: true
        },

        phoneCountryCode: { type: String, trim: true, default: "+91", maxlength: 128 },

        email: {
            type: String,
            trim: true,
            lowercase: true,
            default: "",
            maxlength: 512
        },

        alternatePhone: {
            type: String,
            trim: true,
            default: ""
        },

        alternatePhoneCountryCode: { type: String, trim: true, default: "+91", maxlength: 128 },

        addressLine1: {
            type: String,
            required: [true, "Address is required"],
            trim: true
        },

        addressLine2: {
            type: String,
            trim: true,
            default: ""
        },

        city: {
            type: String,
            required: [true, "City is required"],
            trim: true
        },

        state: {
            type: String,
            required: [true, "State is required"],
            trim: true
        },

        country: {
            type: String,
            required: true,
            default: "India",
            trim: true
        },

        postalCode: {
            type: String,
            required: [true, "Postal code is required"],
            trim: true
        },

        isDefault: {
            type: Boolean,
            default: false
        }
    },
    {
        timestamps: true
    }
);

protectContactData(shippingAddressSchema);

const ShippingAddress = mongoose.model("ShippingAddress", shippingAddressSchema);

export default ShippingAddress;
