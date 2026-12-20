import mongoose from "mongoose";

const refreshSessionSchema = new mongoose.Schema({
    tokenHash: { type: String, required: true, unique: true, select: false },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    rememberMe: { type: Boolean, default: false },
    expiresAt: { type: Date, required: true, index: { expires: 0 } },
    revokedAt: { type: Date, default: null, index: true },
    lastUsedAt: { type: Date, default: null },
}, { timestamps: true });

export default mongoose.model("RefreshSession", refreshSessionSchema);
