import mongoose from "mongoose";

const campaignSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    channel: {
      type: String,
      enum: ["email", "whatsapp", "instagram", "facebook", "google_ads", "social", "other"],
      default: "instagram",
    },
    audience: {
      type: String,
      enum: ["all", "vip", "returning", "new"],
      default: "all",
    },
    linkedPromotion: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Promotion",
      default: null,
    },
    budget: {
      type: Number,
      default: 0,
      min: 0,
    },
    targetPath: {
      type: String,
      default: "/products",
      trim: true,
      maxlength: 200,
    },
    utmSource: {
      type: String,
      default: "",
      trim: true,
      maxlength: 80,
    },
    utmMedium: {
      type: String,
      default: "",
      trim: true,
      maxlength: 80,
    },
    utmCampaign: {
      type: String,
      default: "",
      trim: true,
      maxlength: 120,
    },
    notes: {
      type: String,
      default: "",
      trim: true,
      maxlength: 500,
    },
    status: {
      type: String,
      enum: ["draft", "scheduled", "active", "ended"],
      default: "draft",
      index: true,
    },
    isArchived: {
      type: Boolean,
      default: false,
      index: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  { timestamps: true }
);

export default mongoose.model("Campaign", campaignSchema);
