import mongoose from "mongoose";

const blogSchema = new mongoose.Schema({
    title: { type: String, required: true, trim: true, maxlength: 180 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 180, index: true },
    description: { type: String, required: true, trim: true, maxlength: 30000 },
    keywords: { type: [String], default: [] },
    tagline: { type: String, trim: true, default: "", maxlength: 240 },
    image: { type: String, trim: true, default: "", maxlength: 1000 },
    isActive: { type: Boolean, default: true, index: true },
}, { timestamps: true });

blogSchema.index({ isActive: 1, createdAt: -1 });

export default mongoose.model("Blog", blogSchema);
