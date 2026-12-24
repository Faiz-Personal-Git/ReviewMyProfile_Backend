import mongoose from "mongoose";

const blogCategorySchema = new mongoose.Schema(
    {
        name: { type: String, required: true, trim: true, maxlength: 100 },
        slug: {
            type: String,
            required: true,
            unique: true,
            lowercase: true,
            trim: true,
            maxlength: 100,
            index: true,
        },
        description: { type: String, trim: true, default: "", maxlength: 300 },
        status: {
            type: String,
            enum: ["active", "archived"],
            default: "active",
            index: true,
        },
    },
    { timestamps: true }
);

blogCategorySchema.index({ status: 1, createdAt: 1 });

export default mongoose.model("BlogCategory", blogCategorySchema);
