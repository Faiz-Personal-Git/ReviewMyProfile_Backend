import mongoose from "mongoose";

const userActivityEventSchema = new mongoose.Schema(
  {
    sessionId: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
      index: true,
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
    type: {
      type: String,
      enum: ["screen", "action", "search", "heartbeat"],
      required: true,
      index: true,
    },
    path: {
      type: String,
      default: "/",
      maxlength: 300,
    },
    screenName: {
      type: String,
      default: "",
      maxlength: 160,
    },
    section: {
      type: String,
      default: "site",
      maxlength: 60,
      index: true,
    },
    dashboardTab: {
      type: String,
      default: "",
      maxlength: 80,
    },
    label: {
      type: String,
      default: "",
      maxlength: 200,
    },
    durationSeconds: {
      type: Number,
      default: 0,
      min: 0,
    },
    occurredAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
  },
  {
    timestamps: false,
  }
);

userActivityEventSchema.index({ occurredAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 });
userActivityEventSchema.index({ sessionId: 1, occurredAt: 1 });
userActivityEventSchema.index({ user: 1, occurredAt: -1 });

export default mongoose.model("UserActivityEvent", userActivityEventSchema);
