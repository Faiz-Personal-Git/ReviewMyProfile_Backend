import mongoose from "mongoose";

const packageSchema = new mongoose.Schema({
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    productType: { type: String, required: true, trim: true },
    description: { type: String, trim: true, default: "" },
    isActive: { type: Boolean, default: true }
}, { timestamps: true });

const Package = mongoose.model("Package", packageSchema);
export default Package;
