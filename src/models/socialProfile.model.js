import mongoose from "mongoose";

const socialLinkSchema = new mongoose.Schema({
    platform: { type: String, required: true, trim: true, maxlength: 40 },
    label: { type: String, trim: true, default: "", maxlength: 60 },
    url: { type: String, required: true, trim: true, maxlength: 500 }
}, { _id: true });

const socialProfileSchema = new mongoose.Schema({
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: "Order", required: true, unique: true },
    contactEmail: { type: String, trim: true, lowercase: true, default: "", maxlength: 254 },
    bio: { type: String, trim: true, default: "", maxlength: 500 },
    links: { type: [socialLinkSchema], default: [] }
}, { timestamps: true });

const SocialProfile = mongoose.model("SocialProfile", socialProfileSchema);
export default SocialProfile;
