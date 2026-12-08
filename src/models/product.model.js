
import mongoose from "mongoose";

const productSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: [true, "Product name is required"],
            trim: true
        },

        slug: {
            type: String,
            required: [true, "Product slug is required"],
            unique: true,
            lowercase: true,
            trim: true
        },

        productType: {
            type: String,
            required: [true, "Product type is required"],
            enum: [
                "google_review_card",
                "business_card",
                "personal_card",
                "family_safety_tag",
                "pet_safety_tag",
                "vehicle_safety_tag",
                "luggage_safety_tag"
            ]
        },

        description: {
            type: String,
            trim: true,
            default: ""
        },

        category: { type: String, trim: true, default: "Other" },

        badge: { type: String, trim: true, default: "" },

        images: [{ type: String, trim: true }],

        image: {
            type: String,
            default: ""
        },

        price: { type: Number, min: 0, default: 0 },
        originalPrice: { type: Number, min: 0, default: 0 },
        saving: { type: Number, min: 0, default: 0 },
        cardQuantity: { type: Number, min: 1, default: 1 },
        features: [{ type: String, trim: true }],

        // Legacy variant records remain readable for historical purchases.
        variants: [{ name: String, value: String, images: [String] }],

        isActive: {
            type: Boolean,
            default: true
        }
    },
    {
        timestamps: true
    }
);

const Product = mongoose.model("Product", productSchema);

export default Product;
