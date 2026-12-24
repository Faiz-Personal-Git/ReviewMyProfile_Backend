import mongoose from "mongoose";

const mfaChallengeSchema = new mongoose.Schema({
    tokenHash: { type: String, required: true, unique: true, select: false },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    rememberMe: { type: Boolean, default: false },
    attempts: { type: Number, default: 0 },
    expiresAt: { type: Date, required: true },
    consumedAt: { type: Date, default: null },
}, { timestamps: true });

mfaChallengeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const MfaChallenge = mongoose.model("MfaChallenge", mfaChallengeSchema);
export default MfaChallenge;
