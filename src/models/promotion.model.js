import mongoose from "mongoose";

const promotionSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    offerType: {
      type: String,
      enum: ["seasonal", "flash_sale", "bundle", "first_order", "festive"],
      default: "seasonal",
    },
    discountType: {
      type: String,
      enum: ["percentage", "flat"],
      default: "percentage",
    },
    discountValue: {
      type: Number,
      required: true,
      min: 0,
    },
    minOrderAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    targetScope: {
      type: String,
      enum: ["all", "products", "plans"],
      default: "all",
    },
    audience: {
      type: String,
      enum: ["all", "vip", "returning", "new"],
      default: "all",
    },
    channel: {
      type: String,
      enum: ["website", "all_channels"],
      default: "website",
    },
    bannerText: {
      type: String,
      default: "",
      trim: true,
      maxlength: 180,
    },
    showBanner: {
      type: Boolean,
      default: true,
    },
    startDate: {
      type: Date,
      default: null,
    },
    endDate: {
      type: Date,
      default: null,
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

export default mongoose.model("Promotion", promotionSchema);
