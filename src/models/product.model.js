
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
                "social_media_card",
                "creator_profile",
                "professional_profile",
                "business_profile",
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

        image: {
            type: String,
            default: ""
        },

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
