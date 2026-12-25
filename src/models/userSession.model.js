import mongoose from "mongoose";

const userSessionSchema = new mongoose.Schema(
  {
    sessionId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      maxlength: 120,
    },
    visitorId: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
      index: true,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },
    isAuthenticated: {
      type: Boolean,
      default: false,
      index: true,
    },
    startedAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
    lastSeenAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
    activeSeconds: {
      type: Number,
      default: 0,
      min: 0,
    },
    screenCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    eventCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    isDashboardSession: {
      type: Boolean,
      default: false,
      index: true,
    },
    entryPath: {
      type: String,
      default: "/",
      maxlength: 300,
    },
    exitPath: {
      type: String,
      default: "/",
      maxlength: 300,
    },
    referrer: {
      type: String,
      default: "",
      maxlength: 500,
    },
    utmSource: {
      type: String,
      default: "",
      maxlength: 120,
    },
    utmMedium: {
      type: String,
      default: "",
      maxlength: 120,
    },
    utmCampaign: {
      type: String,
      default: "",
      maxlength: 160,
    },
    device: {
      type: {
        type: String,
        enum: ["desktop", "mobile", "tablet", "unknown"],
        default: "unknown",
      },
      os: { type: String, default: "", maxlength: 80 },
      browser: { type: String, default: "", maxlength: 80 },
      screen: { type: String, default: "", maxlength: 40 },
      language: { type: String, default: "", maxlength: 24 },
      appVersion: { type: String, default: "", maxlength: 60 },
    },
    location: {
      country: { type: String, default: "", maxlength: 80 },
      region: { type: String, default: "", maxlength: 80 },
      city: { type: String, default: "", maxlength: 80 },
      ip: { type: String, default: "", maxlength: 64 },
    },
  },
  {
    timestamps: true,
  }
);

userSessionSchema.index({ lastSeenAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 });
userSessionSchema.index({ user: 1, startedAt: -1 });

export default mongoose.model("UserSession", userSessionSchema);
