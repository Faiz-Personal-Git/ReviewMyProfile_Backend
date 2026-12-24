import mongoose from "mongoose";
import { protectContactData } from "../utils/contactDataEncryption.js";

const socialLinkSchema = new mongoose.Schema(
  {
    platform: {
      type: String,
      required: true,
      trim: true,
      maxlength: 40,
    },
    label: {
      type: String,
      trim: true,
      default: "",
      maxlength: 60,
    },
    url: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
    },
  },
  { _id: true }
);

const socialProfileSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    orderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Order",
      required: true,
      unique: true,
    },

    slug: {
      type: String,
      trim: true,
      lowercase: true,
      unique: true,
      sparse: true,
      match: /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/,
      maxlength: 100,
    },

    displayName: {
      type: String,
      trim: true,
      default: "",
      maxlength: 100,
    },

    profilePhoto: {
      type: String,
      trim: true,
      default: "",
      maxlength: 2000,
    },

    coverPhoto: {
      type: String,
      trim: true,
      default: "",
      maxlength: 2000,
    },

    contactEmail: {
      type: String,
      trim: true,
      lowercase: true,
      default: "",
      maxlength: 512,
    },

    bio: {
      type: String,
      trim: true,
      default: "",
      maxlength: 500,
    },

    // Theme identifier
    themeId: {
      type: String,
      enum: [
        "terracotta",
        "champagne",
        "emerald",
        "navy",
        "plum",
        "espresso",
        "charcoal",
        "rose",
        "white",
        "black",
      ],
      default: "emerald",
    },

    // Theme display name
    theme: {
      type: String,
      trim: true,
      enum: [
        "Burnt Sienna",
        "Champagne Gold",
        "Deep Emerald",
        "Midnight Navy",
        "Royal Plum",
        "Espresso",
        "Graphite",
        "Dusty Rose",
        "Pure White",
        "Midnight Black",
      ],
      default: "Deep Emerald",
    },

    // Theme primary color
    themeColor: {
      type: String,
      enum: [
        "#B86645",
        "#B99A62",
        "#3F7565",
        "#4D647D",
        "#806078",
        "#795D4D",
        "#59615E",
        "#A66F73",
        "#FFFFFF",
        "#111311",
      ],
      default: "#3F7565",
    },

    links: {
      type: [socialLinkSchema],
      default: [],
    },

    builderConfig: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
  },
  { timestamps: true }
);

protectContactData(socialProfileSchema);

const SocialProfile = mongoose.model(
  "SocialProfile",
  socialProfileSchema
);

export default SocialProfile;
